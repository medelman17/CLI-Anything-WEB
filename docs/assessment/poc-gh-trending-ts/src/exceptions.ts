/**
 * Domain exception hierarchy for cli-web-gh-trending.
 *
 * Mirrors the Python exception pattern: a base AppError with typed subclasses
 * for each failure category. Every error serializes to JSON via toDict().
 */

export class AppError extends Error {
  readonly code: string;

  constructor(message: string, code: string = "APP_ERROR") {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
  }

  toDict(): Record<string, unknown> {
    return { error: true, code: this.code, message: this.message };
  }
}

export class AuthError extends AppError {
  readonly recoverable: boolean;

  constructor(
    message: string = "Authentication required. Run: cli-web-gh-trending auth login",
    recoverable: boolean = false,
  ) {
    super(message, "AUTH_EXPIRED");
    this.recoverable = recoverable;
  }
}

export class RateLimitError extends AppError {
  readonly retryAfter: number;

  constructor(retryAfter: number = 60) {
    super(`Rate limited by GitHub. Retry after ${retryAfter}s.`, "RATE_LIMITED");
    this.retryAfter = retryAfter;
  }

  override toDict(): Record<string, unknown> {
    return { ...super.toDict(), retry_after: this.retryAfter };
  }
}

export class NetworkError extends AppError {
  constructor(message: string) {
    super(message, "NETWORK_ERROR");
  }
}

export class ServerError extends AppError {
  readonly statusCode: number;

  constructor(status: number) {
    super(`GitHub server error: HTTP ${status}`, "SERVER_ERROR");
    this.statusCode = status;
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = "resource") {
    super(`${resource} not found`, "NOT_FOUND");
  }
}

export class ParseError extends AppError {
  constructor(message: string) {
    super(message, "PARSE_ERROR");
  }
}
