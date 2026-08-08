import type { PipedriveApiResponse, PipedriveClientConfig, PipedriveSearchData } from "../types/api";
import type { PipedrivePersonPayload } from "../types/mapping";
import type { PipedrivePerson } from "../types/pipedrive";
import { PipedriveApiError, ValidationError } from "../utils/errors";

/**
 * Pipedrive API Client for interacting with Pipedrive REST API v1.
 * Supports searching, creating, and updating Person records with built-in retry and error handling.
 */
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

    // Determine base URL
    if (config.baseUrl) {
      this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    } else if (config.companyDomain && config.companyDomain.trim()) {
      let domain = config.companyDomain.trim();
      // Remove protocol or pipedrive.com suffix if provided
      domain = domain.replace(/^https?:\/\//, "").replace(/\.pipedrive\.com.*$/, "");
      this.baseUrl = `https://${domain}.pipedrive.com/api/v1`;
    } else {
      this.baseUrl = "https://api.pipedrive.com/v1";
    }
  }

  /**
   * Helper method to sleep for a given duration.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Constructs the full URL with the api_token query parameter.
   */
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
   * Executes an HTTP request with exponential backoff retry for rate limits (429) and transient errors (5xx).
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

        // Handle Rate Limit (HTTP 429)
        if (response.status === 429) {
          attempt++;
          if (attempt > this.maxRetries) {
            throw new PipedriveApiError(
              "Rate limit exceeded after maximum retries",
              429,
              endpoint
            );
          }

          const retryAfterHeader = response.headers.get("Retry-After");
          const waitTime = retryAfterHeader
            ? parseInt(retryAfterHeader, 10) * 1000
            : this.retryDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500;

          console.warn(
            `[PipedriveClient] Rate limited on ${endpoint}. Retrying in ${waitTime}ms (Attempt ${attempt}/${this.maxRetries})...`
          );
          await this.sleep(waitTime);
          continue;
        }

        // Handle Transient Server Errors (HTTP 500, 502, 503, 504)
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
            `[PipedriveClient] Server error ${response.status} on ${endpoint}. Retrying in ${waitTime}ms (Attempt ${attempt}/${this.maxRetries})...`
          );
          await this.sleep(waitTime);
          continue;
        }

        const data = (await response.json()) as PipedriveApiResponse<T>;

        // Handle client errors (4xx) or API-level error responses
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

    throw new PipedriveApiError("Request failed unexpectedly", 0, endpoint);
  }

  /**
   * Searches for an existing Pipedrive Person by exact name match.
   * Disambiguates between multiple results if secondary identifiers (email/phone) are provided.
   *
   * @param name Person's full name to search for
   * @param secondaryMatch Optional secondary identifier for disambiguation
   * @returns The matching PipedrivePerson or null if not found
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

    // Filter strictly by exact case-insensitive match on name
    const exactMatches = items.filter(
      (item) => item.item.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );

    if (exactMatches.length === 0) {
      return null;
    }

    let targetItem = exactMatches[0];

    // If multiple exact name matches exist, attempt disambiguation
    if (exactMatches.length > 1) {
      console.warn(
        `[PipedriveClient] Multiple (${exactMatches.length}) exact matches found for person name "${trimmedName}". Attempting disambiguation...`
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
        `[PipedriveClient] Selected Pipedrive Person ID: ${targetItem.item.id} for name "${trimmedName}".`
      );
    }

    // Retrieve the full PipedrivePerson record
    return this.getPersonById(targetItem.item.id);
  }

  /**
   * Retrieves a single Pipedrive Person record by its ID.
   *
   * @param id The Pipedrive Person ID
   * @returns Complete PipedrivePerson record
   */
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

  /**
   * Creates a new Person record in Pipedrive.
   *
   * @param payload Person fields to create
   * @returns The newly created PipedrivePerson
   */
  public async createPerson(payload: PipedrivePersonPayload): Promise<PipedrivePerson> {
    if (!payload || Object.keys(payload).length === 0) {
      throw new ValidationError("Payload cannot be empty when creating a Person");
    }

    const response = await this.request<PipedrivePerson>("/persons", {
      method: "POST",
      body: payload,
    });

    if (!response.data) {
      throw new PipedriveApiError("Failed to create Person: Empty data received", 500, "/persons");
    }

    return response.data;
  }

  /**
   * Updates an existing Person record in Pipedrive.
   *
   * @param id The Pipedrive Person ID to update
   * @param payload Person fields to update
   * @returns The updated PipedrivePerson
   */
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
        `Failed to update Person ${id}: Empty data received`,
        500,
        `/persons/${id}`
      );
    }

    return response.data;
  }
}
