# 02 -- TypeScript Boilerplate Templates

> Companion to the Python `cli-anything-web-plugin/skills/boilerplate/SKILL.md` (816 lines).
> Every template below is a direct port -- same semantics, same conditional logic,
> adapted for modern TypeScript (ES2022+, Node 20+, native `fetch`).

---

## Step 1: Collect Inputs

Same parameters as the Python skill, with naming adjusted for TS conventions.

| Parameter | Type | Source | Example |
|-----------|------|--------|---------|
| `appName` | string | From CLI name (`cli-web-<app>` -> `<app>`) | `hackernews` |
| `APP_NAME` | string | UPPER_SNAKE of appName (replace hyphens with underscores before uppercasing, e.g., `gh-trending` -> `GH_TRENDING`) | `HACKERNEWS` |
| `AppName` | string | PascalCase of appName | `HackerNews` |
| `protocol` | `"rest"` \| `"graphql"` \| `"html-scraping"` \| `"batchexecute"` | Traffic analysis | `rest` |
| `httpClient` | `"fetch"` \| `"got"` | Traffic analysis (`fetch` = default, `got` = TLS fingerprinting, equivalent of Python `curl_cffi`) | `fetch` |
| `authType` | `"none"` \| `"cookie"` \| `"api-key"` \| `"google-sso"` | Site profile | `cookie` |
| `resources` | string[] | From `<APP>.md` endpoint groups | `["stories", "users", "search"]` |
| `hasPolling` | boolean | Any async/long-running operations? | `false` |
| `hasContext` | boolean | Does the CLI need `use <id>` / `status` context? | `false` |
| `hasPartialIds` | boolean | Do resource IDs support prefix matching? | `false` |

---

## Step 2: Decision Matrix

Which parameters control which files.

| File | Always | Conditional on |
|------|--------|----------------|
| `package.json` | Yes | -- |
| `tsconfig.json` | Yes | -- |
| `src/index.ts` | Yes | -- |
| `src/cli.ts` | Yes | -- |
| `src/core/exceptions.ts` | Yes | -- |
| `src/core/config.ts` | Yes | `authType` (skip `AUTH_FILE` / `AUTH_ENV_VAR` if `none`) |
| `src/core/client.ts` | Yes | `protocol`, `httpClient` |
| `src/core/auth.ts` | No | `authType !== "none"` |
| `src/utils/helpers.ts` | Yes | `hasPolling`, `hasContext`, `hasPartialIds` |
| `src/utils/output.ts` | Yes | -- |
| `src/core/rpc/index.ts` | No | `protocol === "batchexecute"` |
| `src/core/rpc/types.ts` | No | `protocol === "batchexecute"` |
| `src/core/rpc/encoder.ts` | No | `protocol === "batchexecute"` |
| `src/core/rpc/decoder.ts` | No | `protocol === "batchexecute"` |

---

## Step 3: Generate Files

### 3.0: Project Structure

Every generated CLI lives in `<app>/agent-harness/` with the following layout:

```
<app>/agent-harness/
  package.json
  tsconfig.json
  src/
    index.ts              # Re-exports version, public types
    cli.ts                # Commander entry point + REPL default
    core/
      exceptions.ts
      config.ts
      client.ts           # One of 5 variants
      auth.ts             # Conditional: authType !== "none"
      rpc/                # Conditional: protocol === "batchexecute"
        index.ts
        types.ts
        encoder.ts
        decoder.ts
    commands/             # One file per resource group
      <resource>.ts
    utils/
      helpers.ts
      output.ts
    tests/
      core.test.ts
      e2e.test.ts
```

### 3.0a: `package.json`

```json
{
  "name": "cli-web-{{appName}}",
  "version": "0.1.0",
  "description": "CLI for {{AppName}}",
  "type": "module",
  "exports": {
    ".": "./dist/index.js"
  },
  "bin": {
    "cli-web-{{appName}}": "./dist/cli.js"
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "start": "node dist/cli.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint src/",
    "typecheck": "tsc --noEmit"
  },
  "engines": {
    "node": ">=20.0.0"
  },
  "dependencies": {
    "commander": "^13.0.0",
    "chalk": "^5.4.0"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "eslint": "^9.0.0"
  }
}
```

**Conditional dependencies** added by variant:

| Condition | Package | Version |
|-----------|---------|---------|
| `httpClient === "got"` | `got` | `^14.0.0` |
| `protocol === "html-scraping"` | `cheerio` | `^1.0.0` |
| `protocol === "html-scraping"` | `@types/cheerio` (dev) | `^1.0.0` |
| `authType !== "none"` | `playwright` | `^1.50.0` |
| always | `ink` | `^5.2.0` (if REPL uses React/Ink, otherwise omit) |

### 3.0b: `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist", "src/tests"]
}
```

### 3.1: `src/index.ts`

```typescript
/**
 * cli-web-{{appName}}: CLI for {{AppName}}.
 */
export const VERSION = "0.1.0";
```

### 3.2: `src/cli.ts`

```typescript
#!/usr/bin/env node

/**
 * Entry point for cli-web-{{appName}}.
 * Run directly: npx cli-web-{{appName}}
 * Or: node dist/cli.js
 */
import { Command } from "commander";
import { VERSION } from "./index.js";
import { handleErrors } from "./utils/helpers.js";

const program = new Command();

program
  .name("cli-web-{{appName}}")
  .version(VERSION)
  .description("CLI for {{AppName}}")
  .option("--json", "Output as JSON (for agents/scripts)")
  .hook("preAction", (thisCommand) => {
    // Propagate --json flag to all subcommands via shared state
    const opts = thisCommand.opts();
    thisCommand.setOptionValue("_jsonMode", opts.json ?? false);
  });

// --- Register subcommands here ---
// import { registerStoriesCommands } from "./commands/stories.js";
// registerStoriesCommands(program);

// Default: launch REPL when no subcommand given
program.action(async (_options, command) => {
  const jsonMode = command.opts().json ?? false;
  if (jsonMode) {
    // No REPL in JSON mode -- print help as JSON
    console.log(JSON.stringify({ error: true, code: "NO_COMMAND", message: "Specify a subcommand. Use --help for usage." }));
    process.exit(1);
  }
  // --- Launch REPL here ---
  console.log("Interactive mode not yet implemented. Use --help for available commands.");
});

await handleErrors(process.argv.includes("--json"), async () => {
  await program.parseAsync(process.argv);
});
```

### 3.3: `src/core/exceptions.ts`

```typescript
/**
 * Typed exception hierarchy for cli-web-{{appName}}.
 *
 * Every exception carries enough context for:
 * - Retry decisions (recoverable flag, retryAfter)
 * - Structured JSON output (toJSON / errorCodeFor)
 * - CLI exit codes (auth=1, server=2, network=3)
 */

// --- Error code string union ---

export type ErrorCode =
  | "AUTH_EXPIRED"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "RPC_ERROR"
  | "UNKNOWN_ERROR"
  | "INTERNAL_ERROR";

// --- Base error ---

export class AppError extends Error {
  override readonly name = "AppError";

  constructor(message: string) {
    super(message);
    // Restore prototype chain (required for extending Error in TS)
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): { error: true; code: ErrorCode; message: string } {
    return {
      error: true,
      code: errorCodeFor(this),
      message: this.message,
    };
  }
}

// --- Auth ---

export class AuthError extends AppError {
  override readonly name = "AuthError";

  /**
   * @param message - Human-readable description
   * @param recoverable - If true, client retries once (token refresh).
   *                      If false, user must re-login.
   */
  constructor(
    message: string,
    public readonly recoverable: boolean = true,
  ) {
    super(message);
  }
}

// --- Rate limit ---

export class RateLimitError extends AppError {
  override readonly name = "RateLimitError";

  /**
   * @param message - Human-readable description
   * @param retryAfter - Seconds to wait before retrying (from Retry-After header)
   */
  constructor(
    message: string,
    public readonly retryAfter: number | undefined = undefined,
  ) {
    super(message);
  }

  override toJSON() {
    const base = super.toJSON();
    if (this.retryAfter !== undefined) {
      return { ...base, retry_after: this.retryAfter };
    }
    return base;
  }
}

// --- Network ---

export class NetworkError extends AppError {
  override readonly name = "NetworkError";
}

// --- Server ---

export class ServerError extends AppError {
  override readonly name = "ServerError";

  /**
   * @param message - Human-readable description
   * @param statusCode - The HTTP status code (500, 502, 503, etc.)
   */
  constructor(
    message: string,
    public readonly statusCode: number = 500,
  ) {
    super(message);
  }
}

// --- Not found ---

export class NotFoundError extends AppError {
  override readonly name = "NotFoundError";
}

// --- RPC ---

export class RPCError extends AppError {
  override readonly name = "RPCError";
}

// --- HTTP status code mapping ---

type ErrorFactory = (msg: string) => AppError;

const STATUS_MAP: Record<number, ErrorFactory> = {
  401: (msg) => new AuthError(msg, true),
  403: (msg) => new AuthError(msg, true),
  404: (msg) => new NotFoundError(msg),
  // 429 handled separately to extract Retry-After header
};

/**
 * Map exception instance to a JSON error code string.
 */
export function errorCodeFor(err: AppError): ErrorCode {
  if (err instanceof AuthError) return "AUTH_EXPIRED";
  if (err instanceof RateLimitError) return "RATE_LIMITED";
  if (err instanceof NotFoundError) return "NOT_FOUND";
  if (err instanceof ServerError) return "SERVER_ERROR";
  if (err instanceof NetworkError) return "NETWORK_ERROR";
  if (err instanceof RPCError) return "RPC_ERROR";
  return "UNKNOWN_ERROR";
}

/**
 * Shared implementation for status-to-exception mapping.
 */
function throwForStatus(
  statusCode: number,
  retryAfterRaw: string | undefined,
  msg: string,
): void {
  if (statusCode < 400) return;

  const factory = STATUS_MAP[statusCode];
  if (factory) throw factory(msg);

  if (statusCode === 429) {
    const retryAfter = retryAfterRaw ? parseFloat(retryAfterRaw) : undefined;
    throw new RateLimitError(msg, retryAfter);
  }

  if (statusCode >= 500 && statusCode < 600) {
    throw new ServerError(msg, statusCode);
  }

  throw new AppError(msg);
}

/**
 * Map a fetch Response to a typed exception. Call after every request.
 *
 * @throws AppError subclass if response status >= 400
 */
export function raiseForStatus(response: Response): void {
  throwForStatus(
    response.status,
    response.headers.get("Retry-After") ?? undefined,
    `HTTP ${response.status}`,
  );
}

/**
 * Variant for non-fetch HTTP clients (got, undici) that provide
 * status + headers as plain objects.
 */
export function raiseForStatusRaw(
  statusCode: number,
  headers: Record<string, string | string[] | undefined>,
  bodyPreview: string = "",
): void {
  const raw = headers["retry-after"];
  throwForStatus(
    statusCode,
    typeof raw === "string" ? raw : undefined,
    `HTTP ${statusCode}: ${bodyPreview.slice(0, 200)}`,
  );
}
```

### 3.4: `src/core/config.ts`

```typescript
/**
 * Configuration constants for cli-web-{{appName}}.
 */
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const APP_NAME = "cli-web-{{appName}}";

/**
 * XDG-compatible config directory.
 * Respects $XDG_CONFIG_HOME on Linux, falls back to ~/.config/.
 */
export const CONFIG_DIR: string = join(
  process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
  APP_NAME,
);

// --- conditional: authType !== "none" ---
export const AUTH_FILE = "auth.json";
export const AUTH_ENV_VAR = "CLI_WEB_{{APP_NAME}}_AUTH_JSON";
// --- end conditional ---

// --- conditional: hasContext ---
export const CONTEXT_FILE = "context.json";
// --- end conditional ---

/**
 * Return (and create) the config directory.
 */
export function getConfigDir(): string {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
  return CONFIG_DIR;
}

// --- conditional: authType !== "none" ---
/**
 * Return the path to auth.json, creating config dir if needed.
 */
export function getAuthPath(): string {
  return join(getConfigDir(), AUTH_FILE);
}
// --- end conditional ---
```

**If `authType === "none"`**: Remove the lines between the
`--- conditional: authType !== "none" ---` markers (`AUTH_FILE`, `AUTH_ENV_VAR`,
and `getAuthPath`).

**If `hasContext === false`**: Remove the `CONTEXT_FILE` constant.

### 3.5: `src/core/client.ts`

Generate ONE of the following variants based on `protocol` and `httpClient`.

#### Variant A: REST + fetch (native)

```typescript
/**
 * HTTP client for cli-web-{{appName}}.
 */
import {
  AppError,
  AuthError,
  NetworkError,
  raiseForStatus,
} from "./exceptions.js";

export interface ClientOptions {
  cookies?: Record<string, string>;
  apiKey?: string;
}

export class {{AppName}}Client {
  static readonly BASE_URL = "https://FILL_IN_BASE_URL";

  private readonly cookies: Record<string, string>;
  private readonly apiKey: string | undefined;
  private readonly headers: Record<string, string>;

  constructor(options: ClientOptions = {}) {
    this.cookies = options.cookies ?? {};
    this.apiKey = options.apiKey;
    this.headers = {
      "User-Agent": "cli-web-{{appName}}/0.1.0",
    };
    if (this.apiKey) {
      this.headers["Authorization"] = `Bearer ${this.apiKey}`;
    }
  }

  private cookieHeader(): string {
    return Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  /**
   * Core request method with auth retry and typed exceptions.
   */
  private async request(
    method: string,
    path: string,
    options: RequestInit & { retryOnAuth?: boolean } = {},
  ): Promise<Response> {
    const { retryOnAuth = true, ...fetchOptions } = options;

    const url = path.startsWith("http")
      ? path
      : `${{{AppName}}Client.BASE_URL}${path}`;

    const cookie = this.cookieHeader();
    const headers: Record<string, string> = {
      ...this.headers,
      ...(fetchOptions.headers as Record<string, string> | undefined),
    };
    if (cookie) {
      headers["Cookie"] = cookie;
    }

    let resp: Response;
    try {
      resp = await fetch(url, {
        ...fetchOptions,
        method,
        headers,
        signal: fetchOptions.signal ?? AbortSignal.timeout(30_000),
      });
    } catch (err) {
      if (err instanceof TypeError || (err as NodeJS.ErrnoException).code === "ECONNREFUSED") {
        throw new NetworkError(`Connection failed: ${err}`);
      }
      if ((err as Error).name === "TimeoutError" || (err as Error).name === "AbortError") {
        throw new NetworkError(`Request timed out: ${err}`);
      }
      throw new NetworkError(`Request failed: ${err}`);
    }

    if ((resp.status === 401 || resp.status === 403) && retryOnAuth) {
      this.refreshAuth();
      return this.request(method, path, { ...options, retryOnAuth: false });
    }

    raiseForStatus(resp);
    return resp;
  }

  private refreshAuth(): void {
    throw new AuthError(
      "Auth expired. Run: cli-web-{{appName}} auth login",
      false,
    );
  }

  // --- Public convenience methods ---

  async get(path: string, options?: RequestInit): Promise<Response> {
    return this.request("GET", path, options);
  }

  private async jsonRequest(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestInit,
  ): Promise<Response> {
    return this.request(method, path, {
      ...options,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json", ...options?.headers as Record<string, string> },
    });
  }

  async post(path: string, body?: unknown, options?: RequestInit): Promise<Response> {
    return this.jsonRequest("POST", path, body, options);
  }

  async put(path: string, body?: unknown, options?: RequestInit): Promise<Response> {
    return this.jsonRequest("PUT", path, body, options);
  }

  async delete(path: string, options?: RequestInit): Promise<Response> {
    return this.request("DELETE", path, options);
  }

  // --- Add endpoint methods here ---
  // async listItems(): Promise<unknown[]> {
  //   const resp = await this.get("/api/items");
  //   return resp.json() as Promise<unknown[]>;
  // }
}
```

#### Variant B: REST + got (TLS fingerprinting, equivalent of curl_cffi)

```typescript
/**
 * HTTP client for cli-web-{{appName}} (got for TLS fingerprinting / anti-bot bypass).
 *
 * got provides HTTP/2, custom TLS settings, and automatic retries.
 * Use this variant when native fetch gets 401/403 from bot detection.
 */
import got, { type Got, type Response as GotResponse, type Options } from "got";
import {
  AuthError,
  NetworkError,
  raiseForStatusRaw,
} from "./exceptions.js";

export interface ClientOptions {
  cookies?: Record<string, string>;
}

export class {{AppName}}Client {
  static readonly BASE_URL = "https://FILL_IN_BASE_URL";

  private readonly cookies: Record<string, string>;
  private readonly client: Got;

  constructor(options: ClientOptions = {}) {
    this.cookies = options.cookies ?? {};
    this.client = got.extend({
      prefixUrl: {{AppName}}Client.BASE_URL,
      headers: {
        "User-Agent": "cli-web-{{appName}}/0.1.0",
      },
      timeout: {
        connect: 10_000,
        response: 30_000,
      },
      http2: true,
      throwHttpErrors: false,
      retry: { limit: 0 },
    });
  }

  /**
   * Core request method with auth retry and typed exceptions.
   */
  private async request(
    method: string,
    path: string,
    options: Options & { retryOnAuth?: boolean } = {},
  ): Promise<GotResponse<string>> {
    const { retryOnAuth = true, ...gotOptions } = options;

    const cookieHeader = Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const headers: Record<string, string> = {
      ...(gotOptions.headers as Record<string, string> | undefined),
    };
    if (cookieHeader) {
      headers["Cookie"] = cookieHeader;
    }

    let resp: GotResponse<string>;
    try {
      resp = await this.client(path, {
        ...gotOptions,
        method: method as Options["method"],
        headers,
      });
    } catch (err) {
      throw new NetworkError(`Connection failed: ${err}`);
    }

    if ((resp.statusCode === 401 || resp.statusCode === 403) && retryOnAuth) {
      this.refreshAuth();
      return this.request(method, path, { ...options, retryOnAuth: false });
    }

    raiseForStatusRaw(
      resp.statusCode,
      resp.headers as Record<string, string>,
      resp.body.slice(0, 200),
    );
    return resp;
  }

  private refreshAuth(): void {
    throw new AuthError(
      "Auth expired. Run: cli-web-{{appName}} auth login",
      false,
    );
  }

  // --- Public convenience methods ---

  async get(path: string, options?: Options): Promise<GotResponse<string>> {
    return this.request("GET", path, options);
  }

  async post(path: string, body?: unknown, options?: Options): Promise<GotResponse<string>> {
    return this.request("POST", path, {
      ...options,
      json: body as Options["json"],
    });
  }

  // --- Add endpoint methods here ---

  close(): void {
    // got does not hold persistent connections; no-op for interface compat
  }
}
```

#### Variant C: HTML Scraping (fetch or got + cheerio)

Use Variant A or B as the base, then add this import and method to the class body:

```typescript
import * as cheerio from "cheerio";

// Add to class body:

/**
 * Fetch a URL and parse the HTML response into a cheerio document.
 */
async parseHtml(path: string): Promise<cheerio.CheerioAPI> {
  const resp = await this.get(path);
  const html = await resp.text();
  return cheerio.load(html);
}
```

If the base is Variant B (got), the method body changes to:

```typescript
async parseHtml(path: string): Promise<cheerio.CheerioAPI> {
  const resp = await this.get(path);
  return cheerio.load(resp.body);
}
```

#### Variant D: GraphQL (fetch or got)

Use Variant A or B as the base, then add this method to the class body:

```typescript
/**
 * Execute a GraphQL query and return the data payload.
 *
 * @throws AppError on GraphQL-level errors
 */
async graphql<T = unknown>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const payload: Record<string, unknown> = { query };
  if (variables) payload.variables = variables;

  const resp = await this.post("/graphql", payload);
  const body = (await resp.json()) as {
    data?: T;
    errors?: Array<{ message: string }>;
  };

  if (body.errors?.length) {
    throw new AppError(
      `GraphQL error: ${body.errors[0].message}`,
    );
  }

  return body.data as T;
}
```

If the base is Variant B (got), the JSON parsing changes to:

```typescript
async graphql<T = unknown>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const payload: Record<string, unknown> = { query };
  if (variables) payload.variables = variables;

  const resp = await this.post("/graphql", payload);
  const body = JSON.parse(resp.body) as {
    data?: T;
    errors?: Array<{ message: string }>;
  };

  if (body.errors?.length) {
    throw new AppError(`GraphQL error: ${body.errors[0].message}`);
  }

  return body.data as T;
}
```

#### Variant E: batchexecute RPC

```typescript
/**
 * HTTP client for cli-web-{{appName}} (Google batchexecute RPC).
 */
import {
  AuthError,
  NetworkError,
  RPCError,
  raiseForStatus,
} from "./exceptions.js";
import { encodeRpc } from "./rpc/encoder.js";
import { decodeResponse } from "./rpc/decoder.js";
import { RPCMethod } from "./rpc/types.js";

export interface ClientOptions {
  cookies?: Record<string, string>;
}

export class {{AppName}}Client {
  static readonly BASE_URL = "https://FILL_IN_BASE_URL";
  static readonly BATCHEXECUTE_PATH = "/_/FILL_IN_SERVICE/data/batchexecute";

  private readonly cookies: Record<string, string>;
  private csrfToken: string | undefined;
  private sessionId: string | undefined;

  constructor(options: ClientOptions = {}) {
    this.cookies = options.cookies ?? {};
  }

  private cookieHeader(): string {
    return Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  /**
   * Execute an RPC call and return the decoded response.
   */
  async rpc(method: RPCMethod, params: unknown[]): Promise<unknown[]> {
    const body = encodeRpc(method, params, this.csrfToken);

    let resp: Response;
    try {
      resp = await fetch(
        `${{{AppName}}Client.BASE_URL}${{{AppName}}Client.BATCHEXECUTE_PATH}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "cli-web-{{appName}}/0.1.0",
            Cookie: this.cookieHeader(),
          },
          body: new URLSearchParams(body).toString(),
          signal: AbortSignal.timeout(60_000),
        },
      );
    } catch (err) {
      if ((err as Error).name === "TimeoutError" || (err as Error).name === "AbortError") {
        throw new NetworkError(`Request timed out: ${err}`);
      }
      throw new NetworkError(`Connection failed: ${err}`);
    }

    raiseForStatus(resp);
    const text = await resp.text();
    return decodeResponse(text, method);
  }

  /**
   * Fetch homepage to extract fresh CSRF/session tokens.
   */
  async refreshTokens(): Promise<void> {
    const resp = await fetch({{AppName}}Client.BASE_URL, {
      headers: {
        "User-Agent": "cli-web-{{appName}}/0.1.0",
        Cookie: this.cookieHeader(),
      },
      redirect: "follow",
    });

    if (resp.status !== 200) {
      throw new AuthError(
        "Token refresh failed. Run: cli-web-{{appName}} auth login",
        false,
      );
    }

    const html = await resp.text();
    // Customize these regex patterns for the target app
    const match = html.match(/"SNlM0e"\s*:\s*"([^"]+)"/);
    if (match) {
      this.csrfToken = match[1];
    }
  }

  // --- Add RPC method wrappers here ---
}
```

### 3.6: `src/utils/helpers.ts`

```typescript
/**
 * Shared helpers for cli-web-{{appName}}.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { AppError, type ErrorCode } from "../core/exceptions.js";

// --- Structured error handler ---

/**
 * Wrap an async function body, catching domain exceptions and emitting
 * structured output or colored stderr messages.
 *
 * Usage:
 *   await handleErrors(jsonMode, async () => { ... });
 */
export async function handleErrors(
  jsonMode: boolean,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof AppError) {
      if (jsonMode) {
        printJson(err.toJSON());
      } else {
        process.stderr.write(`Error: ${err.message}\n`);
      }
      process.exit(1);
    }
    // Unknown error
    if (jsonMode) {
      printJson({
        error: true,
        code: "INTERNAL_ERROR" as ErrorCode,
        message: String(err),
      });
    } else {
      process.stderr.write(`Error: ${err}\n`);
    }
    process.exit(2);
  }
}

/**
 * Print data as formatted JSON to stdout.
 */
export function printJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

// --- conditional: hasPartialIds ---

/**
 * Resolve a partial ID prefix to a single item.
 *
 * @throws AppError if zero or multiple matches.
 */
export function resolvePartialId<T extends Record<string, unknown>>(
  partial: string,
  items: T[],
  key: keyof T & string = "id",
): T {
  const matches = items.filter((item) =>
    String(item[key] ?? "").startsWith(partial),
  );

  if (matches.length === 0) {
    throw new AppError(`No item found matching '${partial}'`);
  }
  if (matches.length > 1) {
    const ids = matches.slice(0, 5).map((m) => String(m[key] ?? ""));
    throw new AppError(`Ambiguous ID '${partial}', matches: ${ids.join(", ")}`);
  }

  return matches[0];
}

// --- end conditional: hasPartialIds ---

// --- conditional: hasPolling ---

export interface PollOptions {
  /** Maximum total wait time in milliseconds. Default: 300_000 (5 min). */
  timeout?: number;
  /** First sleep interval in milliseconds. Default: 2_000. */
  initialDelay?: number;
  /** Cap on sleep interval in milliseconds. Default: 10_000. */
  maxDelay?: number;
  /** Multiplier per iteration. Default: 1.5. */
  backoffFactor?: number;
}

/**
 * Poll checkFn with exponential backoff until it returns a truthy value.
 *
 * @returns The truthy result from checkFn.
 * @throws AppError if timeout is exceeded.
 */
export async function pollUntilComplete<T>(
  checkFn: () => Promise<T | null | undefined | false>,
  options: PollOptions = {},
): Promise<T> {
  const {
    timeout = 300_000,
    initialDelay = 2_000,
    maxDelay = 10_000,
    backoffFactor = 1.5,
  } = options;

  let elapsed = 0;
  let delay = initialDelay;

  while (elapsed < timeout) {
    const result = await checkFn();
    if (result) return result;

    await new Promise((resolve) => setTimeout(resolve, delay));
    elapsed += delay;
    delay = Math.min(delay * backoffFactor, maxDelay);
  }

  throw new AppError(`Operation timed out after ${timeout / 1000}s`);
}

// --- end conditional: hasPolling ---

// --- conditional: hasContext ---

import { CONFIG_DIR, CONTEXT_FILE } from "../core/config.js";

function contextPath(): string {
  return join(CONFIG_DIR, CONTEXT_FILE);
}

/**
 * Read a value from the persistent context file.
 */
export function getContextValue(key: string): string | undefined {
  const p = contextPath();
  if (!existsSync(p)) return undefined;

  const data = JSON.parse(readFileSync(p, "utf-8")) as Record<string, string>;
  return data[key];
}

/**
 * Write a value to the persistent context file.
 */
export function setContextValue(key: string, value: string): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }

  const p = contextPath();
  let data: Record<string, string> = {};
  if (existsSync(p)) {
    data = JSON.parse(readFileSync(p, "utf-8")) as Record<string, string>;
  }
  data[key] = value;
  writeFileSync(p, JSON.stringify(data, null, 2));
}

// --- end conditional: hasContext ---
```

**Conditional sections**: Remove the blocks between `--- conditional: ... ---` /
`--- end conditional: ... ---` markers when the corresponding flag is `false`.

**Note on context functions**: The context section uses a static import of
`CONFIG_DIR` and `CONTEXT_FILE` from `config.ts`. At generation time, when
the conditional block is included, the import is placed at the top of the
file alongside the other imports.

### 3.7: `src/utils/output.ts`

```typescript
/**
 * Structured JSON output helpers for cli-web-{{appName}}.
 */

export interface JsonSuccessPayload {
  success: true;
  data: unknown;
  [key: string]: unknown;
}

export interface JsonErrorPayload {
  error: true;
  code: string;
  message: string;
  [key: string]: unknown;
}

/**
 * Format a successful result as a JSON string.
 */
export function jsonSuccess(data: unknown, extra?: Record<string, unknown>): string {
  const payload: JsonSuccessPayload = { success: true, data, ...extra };
  return JSON.stringify(payload, null, 2);
}

/**
 * Format an error result as a JSON string.
 */
export function jsonError(code: string, message: string, extra?: Record<string, unknown>): string {
  const payload: JsonErrorPayload = { error: true, code, message, ...extra };
  return JSON.stringify(payload, null, 2);
}
```

### 3.8: `src/core/rpc/` (batchexecute only)

Only generate these files when `protocol === "batchexecute"`.

#### `src/core/rpc/index.ts`

```typescript
/**
 * RPC encoding/decoding for Google batchexecute protocol.
 */
export { RPCMethod } from "./types.js";
export { encodeRpc } from "./encoder.js";
export { decodeResponse } from "./decoder.js";
```

#### `src/core/rpc/types.ts`

```typescript
/**
 * RPC method definitions for cli-web-{{appName}}.
 *
 * Each method maps to a batchexecute RPC ID discovered from traffic capture.
 * IMPORTANT: Verify every RPC ID against captured traffic. The same endpoint
 * may use different param structures for different operations.
 */

export interface RPCMethodDef {
  /** The batchexecute RPC ID (e.g., "AbCdEf"). */
  readonly rpcId: string;
  /** Human-readable description. */
  readonly description: string;
}

/**
 * Known RPC methods.
 *
 * Fill in from <APP>.md after traffic analysis.
 */
export const RPCMethod = {
  // EXAMPLE: { rpcId: "AbCdEf", description: "Example operation" },
} as const satisfies Record<string, RPCMethodDef>;

export type RPCMethod = (typeof RPCMethod)[keyof typeof RPCMethod];
```

#### `src/core/rpc/encoder.ts`

```typescript
/**
 * Encode RPC requests for Google batchexecute.
 *
 * Builds the f.req form body expected by /_/SERVICE/data/batchexecute.
 */
import type { RPCMethodDef } from "./types.js";

/**
 * Encode an RPC call into a batchexecute form body.
 *
 * @returns A Record suitable for URLSearchParams encoding.
 */
export function encodeRpc(
  method: RPCMethodDef,
  params: unknown[],
  csrfToken?: string,
): Record<string, string> {
  const inner = JSON.stringify(params);
  const reqBody = JSON.stringify([
    [method.rpcId, inner, null, "generic"],
  ]);

  const body: Record<string, string> = {
    "f.req": reqBody,
  };
  if (csrfToken) {
    body["at"] = csrfToken;
  }
  return body;
}
```

#### `src/core/rpc/decoder.ts`

```typescript
/**
 * Decode batchexecute RPC responses.
 *
 * Google batchexecute responses have a prefix line (e.g., )]}'\\n) followed
 * by length-prefixed JSON arrays. This module strips the prefix and parses
 * the inner payload.
 */
import { RPCError } from "../exceptions.js";
import type { RPCMethodDef } from "./types.js";

/**
 * Decode a batchexecute response and return the inner payload.
 *
 * @param raw - The full response text from batchexecute endpoint.
 * @param method - The RPC method that was called (for error context).
 * @returns Parsed inner JSON array from the RPC response.
 * @throws RPCError if the response cannot be parsed.
 */
export function decodeResponse(raw: string, method: RPCMethodDef): unknown[] {
  const lines = raw.split("\n");
  let outerLineIndex = -1;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith("[[")) {
      outerLineIndex = i;
      break;
    }
  }

  if (outerLineIndex === -1) {
    throw new RPCError(
      `Cannot parse batchexecute response for ${method.rpcId}`,
    );
  }

  let outer: unknown[][];
  try {
    outer = JSON.parse(lines[outerLineIndex]) as unknown[][];
  } catch (err) {
    throw new RPCError(
      `JSON decode failed for ${method.rpcId}: ${err}`,
    );
  }

  // Navigate to inner payload: outer[0][2] contains the JSON string
  try {
    const innerStr = (outer[0] as unknown[])[2];
    if (typeof innerStr === "string") {
      return JSON.parse(innerStr) as unknown[];
    }
    return innerStr as unknown[];
  } catch (err) {
    throw new RPCError(
      `Inner payload extraction failed for ${method.rpcId}: ${err}`,
    );
  }
}
```

---

## Step 4: Post-Generation Checklist

After generating all files, verify:

- [ ] `src/` directory has `index.ts` with version export
- [ ] `src/cli.ts` has shebang (`#!/usr/bin/env node`) and Commander setup
- [ ] All `{{appName}}`, `{{APP_NAME}}`, `{{AppName}}` placeholders are replaced with actual values
- [ ] `FILL_IN_BASE_URL` is noted as requiring replacement during implementation
- [ ] `package.json` has `"type": "module"` and correct `bin` entry pointing to `dist/cli.js`
- [ ] `tsconfig.json` targets `ES2022` with `Node16` module resolution
- [ ] `src/core/exceptions.ts` has `toJSON()` on `AppError` and override on `RateLimitError`
- [ ] `src/core/exceptions.ts` includes both `raiseForStatus` (for fetch `Response`) and `raiseForStatusRaw` (for got/undici)
- [ ] Conditional sections (polling, context, partial IDs) match the collected inputs
- [ ] For `batchexecute` protocol: `src/core/rpc/` directory exists with all four files
- [ ] For non-`batchexecute` protocol: `src/core/rpc/` directory does NOT exist
- [ ] No `require()` calls -- all imports use ESM `import` syntax
- [ ] All file extensions in imports include `.js` suffix (required for Node16 module resolution)
- [ ] `package.json` `exports` field points to `./dist/index.js`
- [ ] If `authType !== "none"`, `playwright` is listed as a dependency
- [ ] `src/utils/helpers.ts` context section includes the static `import` of `CONFIG_DIR` and `CONTEXT_FILE` from `config.ts`

---

## Appendix: Migration Notes from Python Templates

| Python Convention | TypeScript Equivalent | Notes |
|---|---|---|
| `cli_web/` namespace package (no `__init__.py`) | `src/` directory with ESM exports | No namespace package concept; use `exports` in package.json |
| `__init__.py` with `__version__` | `src/index.ts` with `export const VERSION` | |
| `__main__.py` | `src/cli.ts` with shebang + `bin` in package.json | |
| `click` CLI framework | `commander` | Both support nested subcommands and option parsing |
| `httpx` | native `fetch` | Node 20+ has stable built-in fetch |
| `curl_cffi` (TLS fingerprinting) | `got` with HTTP/2 | Closest equivalent for anti-bot bypass |
| `BeautifulSoup4` | `cheerio` | Same CSS selector API, similar parse model |
| `Rich` (tables, spinners) | `chalk` (colors) + `cli-table3` or `ink` (React-based TUI) | |
| `json.dumps(indent=2)` | `JSON.stringify(data, null, 2)` | |
| `setup.py` + `find_namespace_packages` | `package.json` + `tsconfig.json` | |
| `@contextmanager` error handler | `async function handleErrors(jsonMode, fn)` wrapper | |
| `time.sleep()` in polling | `setTimeout` / `await` delay in async polling | |
| `pathlib.Path` | `node:path` + `node:fs` | |
| `os.environ` | `process.env` | |
| `chmod 600` on auth.json | `fs.writeFileSync(path, data, { mode: 0o600 })` | |
| Windows UTF-8 fix | Not needed -- Node uses UTF-8 by default | |
