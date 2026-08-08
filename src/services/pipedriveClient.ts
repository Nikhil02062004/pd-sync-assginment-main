import type { PipedriveApiResponse, PipedriveClientConfig, PipedriveSearchData } from "../types/api";
import type { PipedrivePersonPayload } from "../types/mapping";
import type { PipedrivePerson } from "../types/pipedrive";
import { PipedriveApiError, ValidationError } from "../utils/errors";

export class PipedriveClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  constructor(config: PipedriveClientConfig) {
    if (!config.apiKey || !config.apiKey.trim()) {
      throw new ValidationError(
        "Pipedrive API key is required. Please set PIPEDRIVE_API_KEY in your .env file."
      );
    }

    this.apiKey = config.apiKey.trim();
    this.maxRetries = config.maxRetries ?? 3;
    this.retryDelayMs = config.retryDelayMs ?? 1000;

    if (config.baseUrl) {
      this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    } else if (config.companyDomain && config.companyDomain.trim()) {
      let domain = config.companyDomain.trim();
      domain = domain.replace(/^https?:\/\//, "").replace(/\.pipedrive\.com.*$/, "");
      this.baseUrl = `https://${domain}.pipedrive.com/api/v1`;
    } else {
      this.baseUrl = "https://api.pipedrive.com/v1";
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private buildUrl(endpoint: string, queryParams: Record<string, string | number | boolean> = {}): string {
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const url = new URL(`${this.baseUrl}${cleanEndpoint}`);

    url.searchParams.set("api_token", this.apiKey);

    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }

    return url.toString();
  }

  /**
   * Internal request wrapper handling authentication, JSON serialization, and retry logic for 429 & 5xx.
   */
  private async request<T>(
    endpoint: string,
    options: {
      method?: string;
      body?: any;
      queryParams?: Record<string, string | number | boolean>;
    } = {}
  ): Promise<PipedriveApiResponse<T>> {
    const { method = "GET", body, queryParams } = options;
    const url = this.buildUrl(endpoint, queryParams);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${this.apiKey}`,
    };

    let attempt = 0;

    while (attempt <= this.maxRetries) {
      try {
        const response = await fetch(url, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });

        // 429 Rate Limit
        if (response.status === 429) {
          attempt++;
          if (attempt > this.maxRetries) {
            throw new PipedriveApiError(
              "Rate limit exceeded after maximum retries",
              429,
              endpoint
            );
          }

          const retryAfter = response.headers.get("Retry-After");
          const waitTime = retryAfter
            ? parseInt(retryAfter, 10) * 1000
            : this.retryDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;

          console.warn(
            `[PipedriveClient] Rate limited on ${endpoint}. Retrying in ${Math.round(waitTime)}ms (Attempt ${attempt}/${this.maxRetries})...`
          );
          await this.sleep(waitTime);
          continue;
        }

        // 5xx Server errors
        if (response.status >= 500 && response.status <= 504) {
          attempt++;
          if (attempt > this.maxRetries) {
            throw new PipedriveApiError(
              `Server error ${response.status} after maximum retries`,
              response.status,
              endpoint
            );
          }

          const waitTime = this.retryDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;
          console.warn(
            `[PipedriveClient] Server error ${response.status} on ${endpoint}. Retrying in ${Math.round(waitTime)}ms (Attempt ${attempt}/${this.maxRetries})...`
          );
          await this.sleep(waitTime);
          continue;
        }

        const data = (await response.json()) as PipedriveApiResponse<T>;

        if (!response.ok || !data.success) {
          const errorMessage =
            data.error || `HTTP ${response.status}: ${response.statusText}`;
          throw new PipedriveApiError(
            errorMessage,
            response.status,
            endpoint,
            data,
            data.error_info
          );
        }

        return data;
      } catch (err: any) {
        if (err instanceof PipedriveApiError) {
          throw err;
        }

        attempt++;
        if (attempt > this.maxRetries) {
          throw new PipedriveApiError(
            `Network request failed: ${err.message || err}`,
            0,
            endpoint,
            err
          );
        }

        const waitTime = this.retryDelayMs * Math.pow(2, attempt - 1);
        console.warn(
          `[PipedriveClient] Network error on ${endpoint}. Retrying in ${waitTime}ms (Attempt ${attempt}/${this.maxRetries})...`
        );
        await this.sleep(waitTime);
      }
    }

    throw new PipedriveApiError("Request failed", 0, endpoint);
  }

  /**
   * Search person by name, with fallback disambiguation if multiple items match.
   */
  public async searchPersonByName(
    name: string,
    secondaryMatch?: { email?: string; phone?: string }
  ): Promise<PipedrivePerson | null> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new ValidationError("Person name to search cannot be empty");
    }

    const response = await this.request<PipedriveSearchData>("/persons/search", {
      method: "GET",
      queryParams: {
        term: trimmedName,
        fields: "name",
        exact_match: true,
        limit: 10,
      },
    });

    const items = response.data?.items || [];
    if (items.length === 0) {
      return null;
    }

    // Exact case-insensitive match on person name
    const exactMatches = items.filter(
      (item) => item.item.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );

    if (exactMatches.length === 0) {
      return null;
    }

    let targetItem = exactMatches[0];

    // If multiple exact matches, try matching email or phone
    if (exactMatches.length > 1) {
      console.warn(
        `[PipedriveClient] Multiple (${exactMatches.length}) exact matches found for "${trimmedName}". Disambiguating...`
      );

      if (secondaryMatch?.email) {
        const emailMatch = exactMatches.find((match) =>
          match.item.emails?.some(
            (e) => e.toLowerCase() === secondaryMatch.email!.toLowerCase()
          )
        );
        if (emailMatch) {
          targetItem = emailMatch;
        }
      } else if (secondaryMatch?.phone) {
        const phoneMatch = exactMatches.find((match) =>
          match.item.phones?.some((p) => p.replace(/\D/g, "") === secondaryMatch.phone!.replace(/\D/g, ""))
        );
        if (phoneMatch) {
          targetItem = phoneMatch;
        }
      }

      console.warn(
        `[PipedriveClient] Selected Pipedrive Person ID: ${targetItem.item.id}`
      );
    }

    return this.getPersonById(targetItem.item.id);
  }

  public async getPersonById(id: number): Promise<PipedrivePerson> {
    if (!id || typeof id !== "number") {
      throw new ValidationError("Valid numeric Person ID is required");
    }

    const response = await this.request<PipedrivePerson>(`/persons/${id}`, {
      method: "GET",
    });

    if (!response.data) {
      throw new PipedriveApiError(`Person with ID ${id} not found`, 404, `/persons/${id}`);
    }

    return response.data;
  }

  public async createPerson(payload: PipedrivePersonPayload): Promise<PipedrivePerson> {
    if (!payload || Object.keys(payload).length === 0) {
      throw new ValidationError("Payload cannot be empty when creating a Person");
    }

    const response = await this.request<PipedrivePerson>("/persons", {
      method: "POST",
      body: payload,
    });

    if (!response.data) {
      throw new PipedriveApiError("Failed to create Person: Empty response", 500, "/persons");
    }

    return response.data;
  }

  public async updatePerson(
    id: number,
    payload: PipedrivePersonPayload
  ): Promise<PipedrivePerson> {
    if (!id || typeof id !== "number") {
      throw new ValidationError("Valid numeric Person ID is required for update");
    }

    if (!payload || Object.keys(payload).length === 0) {
      throw new ValidationError("Payload cannot be empty when updating a Person");
    }

    const response = await this.request<PipedrivePerson>(`/persons/${id}`, {
      method: "PUT",
      body: payload,
    });

    if (!response.data) {
      throw new PipedriveApiError(
        `Failed to update Person ${id}: Empty response`,
        500,
        `/persons/${id}`
      );
    }

    return response.data;
  }
}
