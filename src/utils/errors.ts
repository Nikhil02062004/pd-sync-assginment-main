/**
 * Base custom error class for the application.
 */
export abstract class AppError extends Error {
  public abstract readonly name: string;

  constructor(message: string) {
    super(message);
    // Restore prototype chain for custom Error subclass in TypeScript
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when input validation or configuration fails (e.g. missing API key, empty name field).
 */
export class ValidationError extends AppError {
  public readonly name = "ValidationError";

  constructor(message: string, public readonly field?: string) {
    super(message);
  }
}

/**
 * Thrown when mapping operations fail due to invalid mapping syntax or unresolved critical keys.
 */
export class MappingError extends AppError {
  public readonly name = "MappingError";

  constructor(message: string, public readonly key?: string) {
    super(message);
  }
}

/**
 * Thrown when an HTTP request to the Pipedrive API fails.
 */
export class PipedriveApiError extends AppError {
  public readonly name = "PipedriveApiError";

  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly endpoint: string,
    public readonly responseBody?: unknown,
    public readonly errorInfo?: string
  ) {
    const formattedMessage = `[Pipedrive API Error ${statusCode}] on ${endpoint}: ${message}${
      errorInfo ? ` (${errorInfo})` : ""
    }`;
    super(formattedMessage);
  }
}
