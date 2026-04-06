# TypeScript Reference Example Translations

This document translates the six Python reference examples (used by Claude during CLI generation) into idiomatic TypeScript. Each section covers the original pattern's purpose, a full compilable TypeScript translation, TS-specific improvements, and migration notes.

**Target environment**: Node 20+, ES2022+, strict TypeScript  
**Key library substitutions**: `chalk` for colors, `ora` for spinners, `cli-table3` for tables, native `fetch` for HTTP, `fs/promises` for file I/O, `commander` for CLI framework

---

## Table of Contents

1. [Exception Hierarchy](#1-exception-hierarchy)
2. [Client Architecture](#2-client-architecture)
3. [Polling & Backoff](#3-polling--backoff)
4. [Rich Output & JSON Errors](#4-rich-output--json-errors)
5. [Helpers Module](#5-helpers-module)
6. [Persistent Context](#6-persistent-context)

---

## 1. Exception Hierarchy

**Source**: `cli-anything-web-plugin/skills/methodology/references/exception-hierarchy-example.py` (141 lines)

### Purpose and Key Design Decisions

The Python version defines a base `AppError` class with typed subclasses (`AuthError`, `RateLimitError`, `NetworkError`, `ServerError`, `NotFoundError`, `ValidationError`) plus domain-specific extensions. Each exception carries enough metadata for:
- Correct retry logic (only recoverable `AuthError` triggers token refresh)
- Structured JSON error output via `to_dict()` and an error code lookup map
- HTTP status code to exception mapping via `raise_for_status()`

### TypeScript Translation

```typescript
// core/exceptions.ts

// ---------------------------------------------------------------------------
// Error code enum (replaces Python's string-keyed dict)
// ---------------------------------------------------------------------------

export const ErrorCode = {
  AUTH_EXPIRED: "AUTH_EXPIRED",
  RATE_LIMITED: "RATE_LIMITED",
  NOT_FOUND: "NOT_FOUND",
  SERVER_ERROR: "SERVER_ERROR",
  NETWORK_ERROR: "NETWORK_ERROR",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNKNOWN_ERROR: "UNKNOWN_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

// ---------------------------------------------------------------------------
// Structured error response shape
// ---------------------------------------------------------------------------

export interface ErrorResponse {
  error: true;
  code: ErrorCode;
  message: string;
  retry_after?: number;
}

// ---------------------------------------------------------------------------
// Base exception
// ---------------------------------------------------------------------------

export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppError";
    // Fix prototype chain for instanceof checks with ES2015+ targets
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toDict(): ErrorResponse {
    return {
      error: true,
      code: errorCodeFor(this),
      message: this.message,
    };
  }
}

// ---------------------------------------------------------------------------
// Typed subclasses
// ---------------------------------------------------------------------------

export class AuthError extends AppError {
  /**
   * @param message - Human-readable error description
   * @param recoverable - If true, client should refresh tokens and retry once.
   *                      If false (e.g., cookies deleted), user must re-login.
   */
  readonly recoverable: boolean;

  constructor(message: string, recoverable = true) {
    super(message);
    this.name = "AuthError";
    this.recoverable = recoverable;
  }
}

export class RateLimitError extends AppError {
  /**
   * @param message - Human-readable error description
   * @param retryAfter - Seconds to wait before retrying (from Retry-After header)
   */
  readonly retryAfter: number | null;

  constructor(message: string, retryAfter: number | null = null) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }

  override toDict(): ErrorResponse {
    const d = super.toDict();
    if (this.retryAfter !== null) {
      d.retry_after = this.retryAfter;
    }
    return d;
  }
}

export class NetworkError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

export class ServerError extends AppError {
  readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = "ServerError";
    this.statusCode = statusCode;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

// ---------------------------------------------------------------------------
// Domain-specific extensions (examples)
// ---------------------------------------------------------------------------

export class ArtifactNotReadyError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactNotReadyError";
  }
}

export class SourceProcessingError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "SourceProcessingError";
  }
}

// ---------------------------------------------------------------------------
// HTTP status code mapping (used in client.ts)
// ---------------------------------------------------------------------------

type ErrorFactory = (msg: string) => AppError;

const STATUS_CODE_MAP: Record<number, ErrorFactory> = {
  401: (msg) => new AuthError(msg, true),
  403: (msg) => new AuthError(msg, true),
  404: (msg) => new NotFoundError(msg),
  // 429 handled separately to extract Retry-After header
  // 5xx handled by range check below
};

/**
 * Map an HTTP response to a typed exception. Call after every API request.
 * Accepts native fetch Response or any object with status, headers, and text().
 */
export async function raiseForStatus(response: Response): Promise<void> {
  if (response.status < 400) return;

  const body = await response.text();
  const text = body.slice(0, 200);
  const msg = `HTTP ${response.status}: ${text}`;

  const factory = STATUS_CODE_MAP[response.status];
  if (factory) throw factory(msg);

  if (response.status === 429) {
    const retryAfterRaw = response.headers.get("Retry-After");
    const retryAfter = retryAfterRaw ? parseFloat(retryAfterRaw) : null;
    throw new RateLimitError(msg, retryAfter);
  }

  if (response.status >= 500 && response.status < 600) {
    throw new ServerError(msg, response.status);
  }

  throw new AppError(msg);
}

// ---------------------------------------------------------------------------
// Error code lookup
// ---------------------------------------------------------------------------

const EXCEPTION_CODE_MAP: Array<[new (...args: never[]) => AppError, ErrorCode]> = [
  [AuthError, ErrorCode.AUTH_EXPIRED],
  [RateLimitError, ErrorCode.RATE_LIMITED],
  [NotFoundError, ErrorCode.NOT_FOUND],
  [ServerError, ErrorCode.SERVER_ERROR],
  [NetworkError, ErrorCode.NETWORK_ERROR],
  [ValidationError, ErrorCode.VALIDATION_ERROR],
];

export function errorCodeFor(exc: AppError): ErrorCode {
  for (const [ErrorClass, code] of EXCEPTION_CODE_MAP) {
    if (exc instanceof ErrorClass) return code;
  }
  return ErrorCode.UNKNOWN_ERROR;
}
```

### TS-Specific Improvements

- **`raiseForStatus` is async**: Native `fetch` returns a `Response` whose body is consumed via `await response.text()`. The Python version reads `response.text` synchronously (httpx). This is a necessary adaptation.
- **`ErrorCode` const object with derived type**: Replaces Python's loose string dict with a compile-time-checked union type, preventing typos in error codes.
- **`ErrorResponse` interface**: The `toDict()` return type is explicitly typed rather than returning `dict[str, Any]`.
- **`Object.setPrototypeOf` fix**: Required for correct `instanceof` behavior when extending `Error` in TypeScript compiled to ES2015+.
- **`readonly` properties**: `recoverable`, `retryAfter`, `statusCode` are immutable after construction, matching the Python pattern where they are set-once in `__init__`.
- **Tuple array for `EXCEPTION_CODE_MAP`**: Preserves ordered `isinstance` check semantics (important if a subclass of `AuthError` is added later).

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| Hierarchy pattern | Identical -- class inheritance from `AppError` | Same |
| `to_dict()` | Returns plain dict | Returns typed `ErrorResponse` |
| `raise_for_status()` | Synchronous, reads `response.text` | Async, awaits `response.text()` |
| Error code lookup | Dict mapping class -> string | Tuple array mapping class -> const string |
| Status code map | Dict of lambdas | Record of factory functions |
| Domain extensions | Identical pattern | Same |

---

## 2. Client Architecture

**Source**: `cli-anything-web-plugin/skills/methodology/references/client-architecture-example.py` (181 lines)

### Purpose and Key Design Decisions

The Python version defines a `ClientCore` transport layer that handles HTTP requests, auth header/cookie injection, status-to-exception mapping, and single-retry token refresh on 401/403. Namespaced sub-clients (`NotebooksAPI`, `SourcesAPI`, `ArtifactsAPI`) each hold a reference to the shared core. The top-level `AppClient` assembles them and exposes a context-manager interface.

### TypeScript Translation

```typescript
// core/client.ts

import { AppError, AuthError, NetworkError, raiseForStatus } from "./exceptions.js";

// ---------------------------------------------------------------------------
// Shared HTTP transport
// ---------------------------------------------------------------------------

interface RequestOptions {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  retryOnAuth?: boolean;
}

export class ClientCore {
  private readonly baseUrl: string;
  private cookies: Record<string, string>;
  private csrfToken: string | null = null;
  private sessionId: string | null = null;
  private readonly defaultHeaders: Record<string, string>;
  private controller: AbortController | null = null;

  constructor(baseUrl: string, cookies: Record<string, string> = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.cookies = cookies;
    this.defaultHeaders = {
      "User-Agent": "cli-web-app/0.1.0",
    };
  }

  async request<T = unknown>(opts: RequestOptions): Promise<T> {
    const { method, path, body, headers = {}, retryOnAuth = true } = opts;

    const url = `${this.baseUrl}${path}`;
    const cookieHeader = Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const requestHeaders: Record<string, string> = {
      ...this.defaultHeaders,
      ...headers,
      Cookie: cookieHeader,
    };

    if (body !== undefined) {
      requestHeaders["Content-Type"] = "application/json";
    }

    this.controller = new AbortController();
    const timeout = setTimeout(() => this.controller?.abort(), 30_000);

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: requestHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: this.controller.signal,
        redirect: "follow",
      });
    } catch (err) {
      clearTimeout(timeout);
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new NetworkError(`Request timed out: ${method} ${path}`);
      }
      throw new NetworkError(
        `Connection failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      clearTimeout(timeout);
    }

    // Auth retry: refresh tokens on 401/403, retry once
    if ((response.status === 401 || response.status === 403) && retryOnAuth) {
      await this.refreshTokens();
      return this.request<T>({ ...opts, retryOnAuth: false });
    }

    await raiseForStatus(response);

    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  private async refreshTokens(): Promise<void> {
    const cookieHeader = Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const resp = await fetch(`${this.baseUrl}/`, {
      headers: { ...this.defaultHeaders, Cookie: cookieHeader },
      redirect: "follow",
    });

    if (resp.status !== 200) {
      throw new AuthError(
        "Token refresh failed -- session may have expired. Run: cli-web-<app> auth login",
        false
      );
    }

    const html = await resp.text();

    // Example: Google batchexecute token extraction
    // Adapt these regex patterns for your target app
    const csrfMatch = html.match(/"SNlM0e"\s*:\s*"([^"]+)"/);
    if (csrfMatch) this.csrfToken = csrfMatch[1];

    const sessionMatch = html.match(/"FdrFJe"\s*:\s*"([^"]+)"/);
    if (sessionMatch) this.sessionId = sessionMatch[1];
  }

  /**
   * Abort any in-flight request. Useful for REPL cancel (Ctrl+C).
   */
  abort(): void {
    this.controller?.abort();
  }
}

// ---------------------------------------------------------------------------
// Namespaced sub-clients
// ---------------------------------------------------------------------------

export class NotebooksAPI {
  constructor(private readonly core: ClientCore) {}

  async list(): Promise<unknown[]> {
    return this.core.request<unknown[]>({ method: "POST", path: "/api/notebooks" });
  }

  async create(title: string): Promise<Record<string, unknown>> {
    return this.core.request({ method: "POST", path: "/api/notebooks", body: { title } });
  }

  async get(notebookId: string): Promise<Record<string, unknown>> {
    return this.core.request({ method: "GET", path: `/api/notebooks/${notebookId}` });
  }

  async delete(notebookId: string): Promise<void> {
    await this.core.request({ method: "DELETE", path: `/api/notebooks/${notebookId}` });
  }
}

export class SourcesAPI {
  constructor(private readonly core: ClientCore) {}

  async addUrl(notebookId: string, url: string): Promise<Record<string, unknown>> {
    return this.core.request({
      method: "POST",
      path: `/api/notebooks/${notebookId}/sources`,
      body: { url },
    });
  }

  async list(notebookId: string): Promise<unknown[]> {
    return this.core.request<unknown[]>({
      method: "GET",
      path: `/api/notebooks/${notebookId}/sources`,
    });
  }
}

export class ArtifactsAPI {
  constructor(private readonly core: ClientCore) {}

  async generate(
    notebookId: string,
    artifactType: string
  ): Promise<Record<string, unknown>> {
    return this.core.request({
      method: "POST",
      path: `/api/notebooks/${notebookId}/artifacts`,
      body: { type: artifactType },
    });
  }

  async list(notebookId: string): Promise<unknown[]> {
    return this.core.request<unknown[]>({
      method: "GET",
      path: `/api/notebooks/${notebookId}/artifacts`,
    });
  }

  async waitForCompletion(
    notebookId: string,
    taskId: string,
    timeout = 300_000
  ): Promise<Record<string, unknown>> {
    // Uses pollUntilComplete from polling.ts
    const { pollUntilComplete } = await import("./polling.js");

    return pollUntilComplete(
      async () => {
        const artifacts = (await this.list(notebookId)) as Array<
          Record<string, unknown>
        >;
        const match = artifacts.find((a) => a.task_id === taskId);
        if (match && (match.status === "completed" || match.status === "failed")) {
          return match;
        }
        return null;
      },
      { timeout }
    );
  }
}

// ---------------------------------------------------------------------------
// Main client -- assembles sub-clients with shared transport
// ---------------------------------------------------------------------------

export class AppClient {
  private readonly core: ClientCore;
  readonly notebooks: NotebooksAPI;
  readonly sources: SourcesAPI;
  readonly artifacts: ArtifactsAPI;

  constructor(
    baseUrl = "https://app.example.com",
    cookies: Record<string, string> = {}
  ) {
    this.core = new ClientCore(baseUrl, cookies);
    this.notebooks = new NotebooksAPI(this.core);
    this.sources = new SourcesAPI(this.core);
    this.artifacts = new ArtifactsAPI(this.core);
  }

  /**
   * Abort any in-flight request (e.g., on SIGINT in REPL mode).
   */
  abort(): void {
    this.core.abort();
  }
}
```

### TS-Specific Improvements

- **`AbortController` for timeouts**: Replaces httpx's timeout config. Native `fetch` uses signal-based cancellation, which also enables REPL Ctrl+C abort via the public `abort()` method.
- **Async throughout**: All methods return `Promise<T>`. Python's synchronous `httpx.Client` becomes async `fetch`.
- **Generic `request<T>`**: The core request method is generic, so sub-client methods can declare their return types without casts.
- **No context manager / `__enter__`/`__exit__`**: Native `fetch` has no persistent connection pool to close. The client is stateless at the transport level (cookies are injected per-request). If connection pooling is needed later, `undici` provides `Agent` with `Symbol.dispose`.
- **`RequestOptions` interface**: Replaces Python's `**kwargs` with a typed options bag, preventing typos in parameter names.

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| Sub-client pattern | `client.notebooks.list()` | Identical |
| Auth retry (single) | Same logic | Same logic, async |
| Token refresh | Regex on HTML | Identical regex |
| Connection management | `httpx.Client` (persistent pool) | `fetch` (no pool by default) |
| Context manager | `__enter__`/`__exit__` | Not needed; `abort()` available |
| Timeout | `httpx.Timeout(...)` | `AbortController` + `setTimeout` |

---

## 3. Polling & Backoff

**Source**: `cli-anything-web-plugin/skills/methodology/references/polling-backoff-example.py` (135 lines)

### Purpose and Key Design Decisions

Two patterns for async operations: (1) `poll_until_complete()` polls a check function with exponential backoff (2s to 10s) until it returns a result or times out, and (2) `retry_on_rate_limit()` retries on 429 responses with longer backoff (60s to 300s). Both use `time.sleep()` synchronously in Python. A utility `calculate_backoff_delay()` is also provided.

### TypeScript Translation

```typescript
// core/polling.ts

import { RateLimitError } from "./exceptions.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true }
    );
  });
}

// ---------------------------------------------------------------------------
// Poll until complete
// ---------------------------------------------------------------------------

export interface PollOptions {
  /** First sleep duration in milliseconds. Default: 2000 */
  initialInterval?: number;
  /** Maximum sleep between polls in milliseconds. Default: 10000 */
  maxInterval?: number;
  /** Total time before giving up in milliseconds. Default: 300000 (5 min) */
  timeout?: number;
  /** Multiply interval by this each iteration. Default: 1.5 */
  backoffFactor?: number;
  /** AbortSignal to cancel polling early (e.g., on Ctrl+C). */
  signal?: AbortSignal;
}

/**
 * Poll an async check function until it returns a non-null result or times out.
 *
 * @param checkFn - Returns the result when done, or null when still in progress.
 * @param options - Polling configuration.
 * @returns The completed result.
 * @throws TimeoutError if the operation does not complete within the timeout.
 *
 * @example
 * ```ts
 * const result = await pollUntilComplete(async () => {
 *   const artifacts = await client.artifacts.list(nbId);
 *   const match = artifacts.find(a => a.taskId === taskId);
 *   if (match && (match.status === "completed" || match.status === "failed")) {
 *     return match;
 *   }
 *   return null;
 * }, { timeout: 600_000 });
 * ```
 */
export async function pollUntilComplete<T>(
  checkFn: () => Promise<T | null>,
  options: PollOptions = {}
): Promise<T> {
  const {
    initialInterval = 2_000,
    maxInterval = 10_000,
    timeout = 300_000,
    backoffFactor = 1.5,
    signal,
  } = options;

  const start = performance.now();
  let interval = initialInterval;

  while (true) {
    const result = await checkFn();
    if (result !== null) return result;

    const elapsed = performance.now() - start;
    if (elapsed + interval > timeout) {
      throw new Error(
        `Operation timed out after ${Math.round(elapsed / 1000)}s ` +
          `(limit: ${Math.round(timeout / 1000)}s)`
      );
    }

    await sleep(Math.min(interval, maxInterval), signal);
    interval *= backoffFactor;
  }
}

// ---------------------------------------------------------------------------
// Retry on rate limit
// ---------------------------------------------------------------------------

export interface RetryOptions {
  /** Maximum number of retry attempts. Default: 3 */
  maxRetries?: number;
  /** Base delay in milliseconds (first retry). Default: 60000 */
  initialDelay?: number;
  /** Maximum delay cap in milliseconds. Default: 300000 */
  maxDelay?: number;
  /** Multiply delay by this each retry. Default: 2.0 */
  backoffFactor?: number;
  /** AbortSignal to cancel retries early. */
  signal?: AbortSignal;
}

/**
 * Retry a function on RateLimitError with exponential backoff.
 *
 * @param fn - The async function to call. Should throw RateLimitError on 429.
 * @param options - Retry configuration.
 * @returns The function's return value on success.
 * @throws RateLimitError if all retries are exhausted.
 *
 * @example
 * ```ts
 * const result = await retryOnRateLimit(
 *   () => client.artifacts.generate(nbId, "audio"),
 *   { maxRetries: 3 }
 * );
 * ```
 */
export async function retryOnRateLimit<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelay = 60_000,
    maxDelay = 300_000,
    backoffFactor = 2.0,
    signal,
  } = options;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof Error)) throw err;

      // Only retry on RateLimitError (or duck-type check)
      const isRateLimit =
        err instanceof RateLimitError ||
        err.message.toLowerCase().includes("rate limit");

      if (!isRateLimit) throw err;

      lastError = err;
      if (attempt === maxRetries) throw err;

      // Use server's retryAfter if available, otherwise calculate backoff
      const serverRetryAfter =
        err instanceof RateLimitError && err.retryAfter !== null
          ? err.retryAfter * 1000 // Convert seconds to milliseconds
          : null;

      const delay =
        serverRetryAfter ?? Math.min(initialDelay * backoffFactor ** attempt, maxDelay);

      await sleep(delay, signal);
    }
  }

  throw lastError!;
}

// ---------------------------------------------------------------------------
// Backoff delay calculator (standalone utility)
// ---------------------------------------------------------------------------

/**
 * Calculate exponential backoff delay in milliseconds.
 *
 * delay = min(initial * (multiplier ^ attempt), maxDelay)
 */
export function calculateBackoffDelay(
  attempt: number,
  initialDelay = 60_000,
  maxDelay = 300_000,
  multiplier = 2.0
): number {
  return Math.min(initialDelay * multiplier ** attempt, maxDelay);
}
```

### TS-Specific Improvements

- **Async check functions**: `checkFn` returns `Promise<T | null>` instead of synchronous `dict | None`. This fits naturally since the check function typically makes an HTTP call.
- **`AbortSignal` support**: Both `pollUntilComplete` and `retryOnRateLimit` accept an optional `AbortSignal`, enabling cancellation from REPL mode (Ctrl+C) or parent timeout. The Python version has no cancellation mechanism.
- **Cancellable `sleep`**: The helper `sleep()` function respects `AbortSignal`, so polling can be interrupted mid-wait rather than blocking until the next interval completes.
- **Millisecond units**: TypeScript timers use milliseconds natively. The Python version uses seconds. All option defaults are adjusted accordingly (e.g., `2_000` instead of `2.0`).
- **`performance.now()` for elapsed time**: More precise than `Date.now()`, matches Python's `time.perf_counter()`.
- **Options bag pattern**: Named options via interfaces instead of positional arguments, improving readability at call sites.

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| Backoff algorithm | Identical formula | Same formula |
| Time units | Seconds (float) | Milliseconds (number) |
| Sleep | `time.sleep()` (blocking) | `await sleep()` (non-blocking, cancellable) |
| Cancellation | None | `AbortSignal` support |
| Check function | `Callable[[], dict \| None]` | `() => Promise<T \| null>` |
| TypeVar/Generic | `TypeVar("T")` | Generic `<T>` |

---

## 4. Rich Output & JSON Errors

**Source**: `cli-anything-web-plugin/skills/methodology/references/rich-output-example.py` (123 lines)

### Purpose and Key Design Decisions

Provides dual-mode output: human-readable Rich tables/spinners for interactive use, structured JSON for `--json` mode. Four patterns: `json_success()`, `json_error()`, `handle_command_error()`, `with_progress()`, and `print_table()`. The `--json` flag gates which path runs.

### TypeScript Translation

```typescript
// utils/output.ts

import chalk from "chalk";
import ora from "ora";
import Table from "cli-table3";
import { AppError, errorCodeFor, ErrorCode } from "../core/exceptions.js";

// ---------------------------------------------------------------------------
// Structured response types
// ---------------------------------------------------------------------------

interface SuccessResponse<T = unknown> {
  success: true;
  data: T;
  [key: string]: unknown;
}

interface ErrorResponseOutput {
  error: true;
  code: string;
  message: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// JSON output helpers
// ---------------------------------------------------------------------------

/**
 * Format a success response for --json mode.
 */
export function jsonSuccess<T>(data: T, extra: Record<string, unknown> = {}): string {
  const response: SuccessResponse<T> = { success: true, data, ...extra };
  return JSON.stringify(response, null, 2);
}

/**
 * Format an error response for --json mode.
 *
 * Standard error codes:
 * - AUTH_EXPIRED: session expired, re-login needed
 * - RATE_LIMITED: 429, retry after delay
 * - NOT_FOUND: resource doesn't exist
 * - SERVER_ERROR: 5xx from upstream
 * - NETWORK_ERROR: connection/timeout failure
 * - VALIDATION_ERROR: bad input parameters
 */
export function jsonError(
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
): string {
  const response: ErrorResponseOutput = { error: true, code, message, ...extra };
  return JSON.stringify(response, null, 2);
}

// ---------------------------------------------------------------------------
// Error handler (for commands)
// ---------------------------------------------------------------------------

/**
 * Convert an exception to CLI output. Call in command catch blocks.
 *
 * @example
 * ```ts
 * try {
 *   const result = await client.notebooks.list();
 * } catch (err) {
 *   handleCommandError(err, jsonMode);
 *   process.exit(1);
 * }
 * ```
 */
export function handleCommandError(exc: unknown, jsonMode = false): void {
  const message = exc instanceof Error ? exc.message : String(exc);
  // Reuses errorCodeFor from exceptions.ts for the typed hierarchy;
  // falls back to UNKNOWN_ERROR for non-AppError exceptions.
  const code =
    exc instanceof AppError ? errorCodeFor(exc) : ErrorCode.UNKNOWN_ERROR;

  if (jsonMode) {
    console.log(jsonError(code, message));
  } else {
    console.error(chalk.red(`Error: ${message}`));
  }
}

// ---------------------------------------------------------------------------
// Progress spinner (for long operations)
// ---------------------------------------------------------------------------

/**
 * Run an async function with an ora spinner. Suppressed in --json mode.
 *
 * @example
 * ```ts
 * const result = await withProgress(
 *   "Generating audio...",
 *   () => client.artifacts.waitForCompletion(nbId, taskId),
 *   jsonMode
 * );
 * ```
 */
export async function withProgress<T>(
  message: string,
  fn: () => Promise<T>,
  jsonMode = false
): Promise<T> {
  if (jsonMode) return fn();

  const spinner = ora(message).start();
  try {
    const result = await fn();
    spinner.succeed();
    return result;
  } catch (err) {
    spinner.fail();
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Table output (for list commands)
// ---------------------------------------------------------------------------

export interface ColumnDef {
  key: string;
  header: string;
}

/**
 * Print items as a cli-table3 table or JSON.
 *
 * @example
 * ```ts
 * printTable(
 *   notebooks,
 *   [
 *     { key: "id", header: "ID" },
 *     { key: "title", header: "Title" },
 *     { key: "source_count", header: "Sources" },
 *   ],
 *   { title: "Notebooks", jsonMode }
 * );
 * ```
 */
export function printTable(
  items: Array<Record<string, unknown>>,
  columns: ColumnDef[],
  options: { title?: string; jsonMode?: boolean } = {}
): void {
  const { title = "", jsonMode = false } = options;

  if (jsonMode) {
    const projected = items.map((item) =>
      Object.fromEntries(columns.map((c) => [c.key, item[c.key] ?? null]))
    );
    console.log(jsonSuccess(projected));
    return;
  }

  if (title) {
    console.log(chalk.bold(`\n  ${title}`));
  }

  const table = new Table({
    head: columns.map((c) => chalk.cyan(c.header)),
    style: { head: [], border: [] },
  });

  for (const item of items) {
    table.push(columns.map((c) => {
      const val = item[c.key];
      const display = val !== null && val !== undefined ? String(val) : "\u2014";
      return c.key === "id" ? chalk.cyan(display) : display;
    }));
  }

  console.log(table.toString());
}
```

### TS-Specific Improvements

- **`ora` replaces Rich console.status**: `ora` is the standard Node.js spinner. It provides `.start()`, `.succeed()`, `.fail()` which map well to Rich's status context manager.
- **`cli-table3` replaces Rich Table**: A widely-used Node table renderer. Column styles are applied via `chalk` rather than Rich's built-in style system.
- **`withProgress` is async**: The spinner wraps an async operation naturally. The Python version wraps a synchronous callable inside `console.status()`.
- **Spinner succeed/fail states**: Unlike Rich's context manager which just stops, `ora` can show check/cross marks on completion or failure.
- **Typed column definitions**: `ColumnDef` interface replaces Python's `list[tuple[str, str]]`, giving named fields instead of index-based tuple access.
- **Intersection type for response shapes**: `SuccessResponse<T>` uses generics for the data payload, enabling downstream type inference.

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| JSON formatting | `json.dumps(..., indent=2)` | `JSON.stringify(..., null, 2)` |
| Error output | `click.echo(..., err=True)` | `console.error(chalk.red(...))` |
| Spinner | Rich `console.status()` | `ora().start()` |
| Table | Rich `Table` | `cli-table3` |
| Dual-mode pattern | Identical -- `if jsonMode` gates | Same |

---

## 5. Helpers Module

**Source**: `cli-anything-web-plugin/skills/methodology/references/helpers-module-example.py` (204 lines)

### Purpose and Key Design Decisions

Shared utility module that eliminates boilerplate across command files: `resolve_partial_id()` for UUID prefix matching, `handle_errors()` context manager for catch-all error formatting, `require_notebook()` for optional-when-context-set arguments, `sanitize_filename()`, `retry_on_rate_limit()`, and persistent context read/write.

### TypeScript Translation

```typescript
// utils/helpers.ts

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import chalk from "chalk";

import { AppError, errorCodeFor, ErrorCode } from "../core/exceptions.js";

// ---------------------------------------------------------------------------
// Partial ID resolution
// ---------------------------------------------------------------------------

interface Identifiable {
  id: string;
  [key: string]: unknown;
}

/**
 * Resolve a partial ID prefix to a full item.
 *
 * Users can type 'abc' instead of 'abc123-long-uuid'. If >= 20 chars,
 * skip list lookup (assume complete). Otherwise prefix-match.
 *
 * @example
 * ```ts
 * const nbs = await client.notebooks.list();
 * const matched = resolvePartialId("abc", nbs, { kind: "notebook" });
 * const nb = await client.notebooks.get(matched.id);
 * ```
 */
export function resolvePartialId<T extends Identifiable>(
  partial: string,
  items: T[],
  options: { idAttr?: keyof T & string; labelAttr?: keyof T & string; kind?: string } = {}
): T {
  const { idAttr = "id", labelAttr = "title", kind = "item" } = options;

  if (partial.length >= 20) {
    const exact = items.find((item) => String(item[idAttr]) === partial);
    if (exact) return exact;
    throw new Error(`${kind} '${partial}' not found`);
  }

  const partialLower = partial.toLowerCase();
  const matches = items.filter((item) =>
    String(item[idAttr] ?? "")
      .toLowerCase()
      .startsWith(partialLower)
  );

  if (matches.length === 1) return matches[0];

  if (matches.length === 0) {
    throw new Error(`No ${kind} matching '${partial}'`);
  }

  const lines = matches.slice(0, 5).map((m) => {
    const id = String(m[idAttr]).slice(0, 16);
    const label = String(m[labelAttr] ?? "");
    return `  ${id}...  ${label}`;
  });
  throw new Error(
    `Ambiguous: '${partial}' matches ${matches.length} ${kind}s:\n${lines.join("\n")}`
  );
}

// ---------------------------------------------------------------------------
// Error handler wrapper
// ---------------------------------------------------------------------------

/**
 * Wrap an async command function with error handling.
 *
 * Exit codes: 1=user error, 2=system error.
 *
 * Replaces the Python context manager pattern. In TypeScript, we use a
 * higher-order function since there's no `with` statement equivalent.
 *
 * Commander passes (arg1, arg2, ..., opts, command) to actions.
 * This wrapper captures all arguments and extracts jsonMode from the
 * last object argument's `json` property.
 *
 * @example
 * ```ts
 * // Options-only command:
 * program.command("list")
 *   .option("--json", "Output as JSON")
 *   .action(handleErrors(async (opts: { json?: boolean }) => {
 *     const client = new AppClient();
 *     const items = await client.notebooks.list();
 *     printTable(items, columns, { jsonMode: opts.json });
 *   }));
 *
 * // Command with positional argument:
 * program.command("get").argument("<id>")
 *   .option("--json", "Output as JSON")
 *   .action(handleErrors(async (id: string, opts: { json?: boolean }) => {
 *     // ...
 *   }));
 * ```
 */
export function handleErrors<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<void>
): (...args: TArgs) => Promise<void> {
  return async (...args: TArgs) => {
    try {
      await fn(...args);
    } catch (err) {
      if (err instanceof Error && err.message === "commander.helpDisplayed") {
        return;
      }

      const message = err instanceof Error ? err.message : String(err);
      const code =
        err instanceof AppError ? errorCodeFor(err) : ErrorCode.UNKNOWN_ERROR;
      const exitCode = code !== ErrorCode.UNKNOWN_ERROR ? 1 : 2;

      // Extract jsonMode: Commander puts the options object as the
      // last non-Command argument. Find it by looking for { json: ... }.
      let jsonMode = false;
      for (const arg of args) {
        if (typeof arg === "object" && arg !== null && "json" in arg) {
          jsonMode = Boolean((arg as Record<string, unknown>).json);
          break;
        }
      }

      if (jsonMode) {
        console.log(JSON.stringify({ error: true, code, message }));
      } else {
        console.error(chalk.red(`Error: ${message}`));
      }

      process.exit(exitCode);
    }
  };
}

// ---------------------------------------------------------------------------
// Persistent context
// ---------------------------------------------------------------------------

// Replace <app> with your app name (e.g., "notebooklm", "monday")
const APP_NAME = "<app>";
const CONFIG_DIR = join(homedir(), ".config", `cli-web-${APP_NAME}`);
const CONTEXT_FILE = join(CONFIG_DIR, "context.json");

async function readContext(): Promise<Record<string, unknown>> {
  try {
    const raw = await readFile(CONTEXT_FILE, "utf-8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function writeContext(ctx: Record<string, unknown>): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  await writeFile(CONTEXT_FILE, JSON.stringify(ctx, null, 2), "utf-8");
}

/**
 * Get a value from persistent context.json.
 */
export async function getContextValue(key: string): Promise<unknown> {
  const ctx = await readContext();
  return ctx[key] ?? null;
}

/**
 * Set a value in persistent context.json.
 */
export async function setContextValue(key: string, value: unknown): Promise<void> {
  const ctx = await readContext();
  ctx[key] = value;
  await writeContext(ctx);
}

// ---------------------------------------------------------------------------
// Require resource (context-aware argument)
// ---------------------------------------------------------------------------

/**
 * Get resource ID from argument or persistent context.
 *
 * Enables: `sources list` (uses context) vs `sources list --notebook abc123`
 *
 * Rename to match your app's primary entity (e.g., requireProject, requireWorkspace).
 */
export async function requireNotebook(notebookArg: string | undefined): Promise<string> {
  if (notebookArg) return notebookArg;

  const ctxId = await getContextValue("notebook_id");
  if (typeof ctxId === "string" && ctxId) return ctxId;

  throw new Error(
    "No resource specified. Use --resource <id> or: cli-web-<app> use <id>"
  );
}

// ---------------------------------------------------------------------------
// Filename sanitization
// ---------------------------------------------------------------------------

const INVALID_CHARS = new Set('/\\:*?"<>|'.split(""));

/**
 * Convert a title to a safe filename.
 */
export function sanitizeFilename(name: string, maxLength = 240): string {
  if (!name || !name.trim()) return "untitled";

  const safe = Array.from(name)
    .map((c) => (INVALID_CHARS.has(c) ? "_" : c))
    .join("")
    .replace(/^[. ]+|[. ]+$/g, "");

  return (safe || "untitled").slice(0, maxLength);
}

// ---------------------------------------------------------------------------
// Retry on rate limit (re-exported from polling.ts)
// ---------------------------------------------------------------------------

// The full implementation lives in core/polling.ts (Section 3).
// Re-export here so command files can import from a single helpers module.
export { retryOnRateLimit } from "../core/polling.js";
```

### TS-Specific Improvements

- **Higher-order function replaces context manager**: Python's `with handle_errors()` becomes `handleErrors(async () => { ... })`. This wraps the command action and catches errors, matching how `commander` and `clipanion` wire up action handlers.
- **`resolvePartialId` is generic**: `<T extends Identifiable>` ensures the return type matches the input array's element type. Python's version returns untyped items.
- **Async context functions**: `getContextValue` and `setContextValue` use `fs/promises` instead of synchronous `Path.read_text()` / `Path.write_text()`.
- **`options` bag replaces keyword args**: `resolvePartialId(..., { kind: "notebook" })` is clearer than positional kwargs.
- **Try-read instead of existence check**: `readContext()` reads directly and catches `ENOENT`, avoiding the TOCTOU race of checking existence then reading.

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| `resolve_partial_id()` | Same logic | Generic-typed |
| `handle_errors()` | Context manager (`with`) | Higher-order function wrapper |
| Context persistence | `Path.read_text()` / `write_text()` | `fs/promises` read/write |
| `sanitize_filename()` | Same logic | Same logic, `Set` for lookup |
| `retry_on_rate_limit()` | Inline in helpers | Re-exported from `polling.ts` |
| Config path | `Path.home() / ".config"` | `homedir() + path.join()` |

---

## 6. Persistent Context

**Source**: `cli-anything-web-plugin/skills/methodology/references/persistent-context-example.py` (115 lines)

### Purpose and Key Design Decisions

Implements `use <id>` and `status` commands that persist a working context (notebook, project, workspace) across CLI sessions. The `use` command resolves partial IDs and saves to `~/.config/cli-web-<app>/context.json`. Commands can then omit `--<resource>` when context is set, via `require_<resource>()`.

### TypeScript Translation

```typescript
// app-cli.ts
// Persistent context & partial ID pattern using Commander

import { Command } from "commander";
import chalk from "chalk";
import {
  resolvePartialId,
  handleErrors,
  setContextValue,
  getContextValue,
  requireNotebook,
} from "./utils/helpers.js";
import { jsonSuccess } from "./utils/output.js";

// Placeholder -- replace with your generated client
declare class AppClient {
  listResources(): Promise<Array<{ id: string; title: string }>>;
  listItems(resourceId: string): Promise<Array<Record<string, unknown>>>;
  getItem(itemId: string): Promise<Record<string, unknown>>;
}

declare function getAuthStatus(): Promise<{ configured: boolean; message: string }>;

// ---------------------------------------------------------------------------
// Root CLI
// ---------------------------------------------------------------------------

const program = new Command()
  .name("cli-web-app")
  .version("0.1.0")
  .description("CLI for App");

// ---------------------------------------------------------------------------
// use <id> -- set current resource context
// ---------------------------------------------------------------------------

program
  .command("use")
  .argument("<resource-id>", "Resource ID (partial prefix OK)")
  .description("Set the current resource context (persists across sessions)")
  .action(
    handleErrors(async (resourceId: string) => {
      const client = new AppClient();
      const allItems = await client.listResources();
      const matched = resolvePartialId(resourceId, allItems, { kind: "resource" });

      await setContextValue("resource_id", matched.id);
      await setContextValue("resource_title", matched.title);

      console.log(`  Now using: ${chalk.bold(matched.title)} (${chalk.cyan(matched.id)})`);
    })
  );

// ---------------------------------------------------------------------------
// status -- show current context and auth status
// ---------------------------------------------------------------------------

program
  .command("status")
  .option("--json", "Output as JSON")
  .description("Show current context and auth status")
  .action(
    handleErrors(async (opts: { json?: boolean }) => {
      const status: Record<string, unknown> = {
        resource_id: await getContextValue("resource_id"),
        resource_title: await getContextValue("resource_title"),
      };

      // Add auth status if the app requires auth
      try {
        status.auth = await getAuthStatus();
      } catch {
        status.auth = { configured: false, message: "No auth required" };
      }

      if (opts.json) {
        console.log(jsonSuccess(status));
      } else {
        const title = status.resource_title ?? "(none)";
        const authMsg =
          (status.auth as { message?: string })?.message ?? "unknown";
        console.log(`  Resource: ${chalk.bold(String(title))}`);
        console.log(`  Auth: ${authMsg}`);
      }
    })
  );

// ---------------------------------------------------------------------------
// items -- resource-scoped commands
// ---------------------------------------------------------------------------

const items = program
  .command("items")
  .description("Item commands");

items
  .command("list")
  .option("--resource <id>", "Resource ID (optional if context set)")
  .option("--json", "Output as JSON")
  .description("List items in a resource")
  .action(
    handleErrors(async (opts: { resource?: string; json?: boolean }) => {
      const resId = await requireNotebook(opts.resource);
      const client = new AppClient();
      const result = await client.listItems(resId);
      // ... output items via printTable or jsonSuccess
      if (opts.json) {
        console.log(jsonSuccess(result));
      } else {
        console.log(result);
      }
    })
  );

items
  .command("get")
  .argument("<item-id>", "Item ID (partial prefix OK)")
  .option("--json", "Output as JSON")
  .description("Get an item by ID (partial prefix OK)")
  .action(
    handleErrors(async (itemId: string, opts: { json?: boolean }) => {
      const client = new AppClient();
      const allItems = await client.listItems("all");
      const matched = resolvePartialId(itemId, allItems as Array<{ id: string; [k: string]: unknown }>, {
        kind: "item",
      });
      const item = await client.getItem(matched.id);
      // ... output item
      if (opts.json) {
        console.log(jsonSuccess(item));
      } else {
        console.log(item);
      }
    })
  );

// ---------------------------------------------------------------------------
// Context file format
// ---------------------------------------------------------------------------
// ~/.config/cli-web-<app>/context.json
// {
//   "resource_id": "abc123-full-uuid",
//   "resource_title": "My Project"
// }

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export { program };

// When run directly:
// program.parse(process.argv);
```

### TS-Specific Improvements

- **Commander replaces Click**: Commander is the closest Node.js equivalent to Click's `@click.group(invoke_without_command=True)` pattern. Subcommands are chained declaratively.
- **`handleErrors` wraps actions**: Instead of `with handle_errors()` inside each command, the `handleErrors` HOF wraps the entire action callback. This is cleaner than try/catch in every handler.
- **Async context access**: `getContextValue` and `setContextValue` are awaited. In Python they are synchronous file operations.
- **`declare class` placeholders**: TypeScript's `declare` keyword is used for the client placeholder (the Python version imports from the generated package). This makes the reference compilable without the actual client implementation.
- **Options as typed parameter**: Commander passes options as a typed object to the action, replacing Click's decorator-based `@click.option` injection.

### What Changes vs What Stays the Same

| Aspect | Python | TypeScript |
|--------|--------|------------|
| CLI framework | Click decorators | Commander method chaining |
| `use` command | Identical logic | Same, async |
| `status` command | Identical logic | Same, async |
| Context file | Same path, same format | Same |
| `require_<resource>()` | Same pattern | Same, async |
| Partial ID resolution | Same algorithm | Same, generic-typed |
| Error handling | `with handle_errors()` | `handleErrors(async () => {...})` |
| Invoke-without-command | `@click.group(invoke_without_command=True)` | Commander default behavior |

---

## Cross-Cutting Migration Notes

### Library Mapping Summary

| Python Library | TypeScript Replacement | Notes |
|---------------|----------------------|-------|
| Click | Commander | Closest API match for groups, options, arguments |
| httpx | Native `fetch` | No external dependency needed; `undici` for advanced pooling |
| Rich (tables) | cli-table3 | Widely used, similar column-based API |
| Rich (spinners) | ora | Standard Node.js spinner |
| Rich (colors) | chalk | De facto standard for terminal colors |
| pathlib.Path | node:path + node:fs/promises | Two modules replace one; async by default |
| json (stdlib) | JSON (global) | Built-in, no import needed |
| time.sleep() | setTimeout promise / custom sleep | Non-blocking, cancellable with AbortSignal |
| contextlib.contextmanager | Higher-order function | No `with` statement equivalent in TS |
| typing.TypeVar | Generics `<T>` | First-class language feature |
| re (regex) | String.match / RegExp | Built-in |
| sys.exit() | process.exit() | Direct equivalent |

### Patterns That Improve in TypeScript

1. **AbortController**: Adds cancellation support to polling, retries, and HTTP requests that Python lacks without `asyncio`.
2. **Generics**: `resolvePartialId<T>`, `pollUntilComplete<T>`, `retryOnRateLimit<T>` preserve return types through the call chain without runtime casts.
3. **Discriminated unions**: The `ErrorCode` const + type pattern catches invalid error codes at compile time.
4. **Async/await pervasive**: All I/O is non-blocking by default. Python's synchronous httpx and file operations become naturally async.

### Patterns That Require Care in TypeScript

1. **Error subclass instanceof**: Requires `Object.setPrototypeOf(this, new.target.prototype)` in each constructor when targeting ES2015+. Easy to forget.
2. **No context manager**: The `with handle_errors()` pattern does not translate directly. Higher-order functions or try/catch wrappers are the standard alternative.
3. **No `**kwargs`**: Python's `**kwargs` in `request()` becomes a typed `RequestOptions` interface. More verbose but safer.
4. **Time units**: Python uses seconds (float), TypeScript/Node uses milliseconds (integer). Conversion errors are a common migration bug.
