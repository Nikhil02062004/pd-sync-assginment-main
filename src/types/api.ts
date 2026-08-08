/**
 * Standard Pipedrive API v1 Response envelope.
 */
export interface PipedriveApiResponse<T> {
  success: boolean;
  data: T | null;
  additional_data?: {
    pagination?: {
      start: number;
      limit: number;
      more_items_in_collection: boolean;
      next_start?: number;
    };
    [key: string]: any;
  };
  error?: string;
  error_info?: string;
  status?: string;
}

/**
 * Item structure returned by Pipedrive `/v1/persons/search` endpoint.
 */
export interface PipedriveSearchItem {
  result_score?: number;
  item: {
    id: number;
    type: string;
    name: string;
    phones?: string[];
    emails?: string[];
    primary_email?: string;
    owner?: {
      id: number;
    };
    organization?: {
      id: number;
      name: string;
    } | null;
    custom_fields?: string[];
    notes?: string[];
    [key: string]: any;
  };
}

export interface PipedriveSearchData {
  items: PipedriveSearchItem[];
}

/**
 * Configuration options for initializing the PipedriveClient.
 */
export interface PipedriveClientConfig {
  /** Pipedrive personal API token */
  apiKey: string;
  /** Optional company domain (e.g. 'mycompany' or 'mycompany.pipedrive.com') */
  companyDomain?: string;
  /** Optional override for the base API URL */
  baseUrl?: string;
  /** Maximum number of retry attempts on rate limit (429) or transient 5xx errors */
  maxRetries?: number;
  /** Initial delay in milliseconds for exponential backoff */
  retryDelayMs?: number;
}
