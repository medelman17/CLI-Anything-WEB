# 08 -- Auth & Browser Pattern Analysis

Assessment of all authentication and browser automation patterns across the 14 generated
CLIs. Evaluates TypeScript equivalents, highlights the Playwright advantage (TS is its
native language), and provides working code for every auth pattern.

---

## 1. Auth Pattern Inventory

### Summary Table

| Pattern | CLIs | Python Implementation | TS Advantage / Change |
|---|---|---|---|
| No auth | gh-trending, youtube, codewiki, futbin, gai, pexels, unsplash, producthunt | No `auth.py` | Same -- no auth needed |
| Cookie-based (form login) | hackernews | `httpx` POST to `/login`, extract `Set-Cookie`, store in `auth.json` | Same pattern, `node:fs/promises` for storage |
| Browser login (Google SSO) | stitch, notebooklm | `sync_playwright` + `launch_persistent_context` + cookie domain priority | Native Playwright -- **simpler**, no sync wrapper |
| Browser login (OpenAI SSO) | chatgpt | Playwright for initial login, `camoufox` (stealth Firefox) for headless ops | `puppeteer-extra-plugin-stealth` or `playwright-extra` |
| Token/Bearer (cookie-extracted) | reddit | Browser login extracts `token_v2` cookie, used as Bearer token | Same pattern, native Playwright |
| AWS WAF bypass | booking | `sync_playwright` for WAF challenge, `curl_cffi` for subsequent requests | **Gap** -- `curl-impersonate` via `node-curl-impersonate` or `got-scraping` |

### Detailed Pattern Breakdown

**8 CLIs (57%)** require no auth at all. This is the majority case. The generator
just skips the auth module entirely.

**3 CLIs (21%)** use Google SSO via Playwright persistent context (stitch, notebooklm,
reddit uses a similar browser-login flow). These all share an identical pattern:
open browser, user logs in, extract cookies, save to `auth.json`.

**1 CLI (7%)** uses form-based login (hackernews). Simple POST with credentials,
extract cookie from response headers. No browser needed for initial auth.

**1 CLI (7%)** uses Camoufox stealth browser (chatgpt). Playwright for login,
Camoufox for headless operations to bypass Cloudflare managed challenges.

**1 CLI (7%)** uses AWS WAF bypass (booking). Browser solves JavaScript challenge,
`aws-waf-token` cookie enables subsequent HTTP requests.

---

## 2. Google Cookie Domain Priority

This is the most critical auth bug for international users and affects every Google
SSO CLI (stitch, notebooklm).

### The Problem

Playwright's `storageState()` captures cookies from **all visited domains**. For a user
in Israel, the same cookie names (`SID`, `__Secure-1PSID`, `HSID`, etc.) appear on
both `.google.com` and `.google.co.il`. When naively flattened:

```python
# BROKEN -- last value wins. Israeli user's .google.co.il overrides .google.com
cookies = {c["name"]: c["value"] for c in state.get("cookies", [])}
```

The `.google.co.il` value for `__Secure-1PSID` is a different session token -- valid
on `google.co.il` but rejected by `notebooklm.google.com`. The request gets 302'd to
the Google login page.

### The Fix (Current Python)

From `stitch/agent-harness/cli_web/stitch/core/auth.py` (lines 212-242):

```python
def _extract_cookies(raw_cookies: list) -> dict:
    result = {}
    result_domains: dict[str, str] = {}
    for c in raw_cookies:
        domain = c.get("domain", "")
        name = c.get("name", "")
        if domain not in allowed or not name:
            continue
        # Prefer .google.com over regional domains
        if name not in result or domain == ".google.com":
            result[name] = c.get("value", "")
            result_domains[name] = domain
    return result
```

### TypeScript Equivalent

```typescript
/**
 * Google regional ccTLDs that may produce duplicate cookies.
 * When the same cookie name appears on both .google.com and a regional
 * domain, the .google.com value must win.
 */
const GOOGLE_REGIONAL_CCTLDS = new Set([
  // Major regions
  "google.co.uk", "google.co.jp", "google.co.kr", "google.co.in",
  "google.co.il", "google.co.za", "google.co.nz", "google.co.id",
  "google.co.th", "google.co.ke", "google.co.tz",
  // .com.XX variants
  "google.com.au", "google.com.br", "google.com.sg", "google.com.hk",
  "google.com.mx", "google.com.ar", "google.com.tr", "google.com.tw",
  "google.com.eg", "google.com.pk", "google.com.ng", "google.com.ph",
  "google.com.co", "google.com.vn", "google.com.ua", "google.com.pe",
  "google.com.sa", "google.com.my", "google.com.bd",
  // European
  "google.de", "google.fr", "google.it", "google.es", "google.nl",
  "google.pl", "google.se", "google.no", "google.fi", "google.dk",
  "google.at", "google.ch", "google.be", "google.pt", "google.ie",
  "google.cz", "google.ro", "google.hu", "google.gr", "google.bg",
  "google.sk", "google.hr", "google.lt", "google.lv", "google.ee",
  "google.si",
  // Other
  "google.ru", "google.ca", "google.cl", "google.ae",
]);

interface PlaywrightCookie {
  name: string;
  value: string;
  domain: string;
  path?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}

function buildAllowedDomains(appDomain: string): Set<string> {
  const allowed = new Set([
    ".google.com", "google.com",
    `.${appDomain}`, appDomain,
    ".accounts.google.com", "accounts.google.com",
    ".googleusercontent.com",
  ]);
  for (const cctld of GOOGLE_REGIONAL_CCTLDS) {
    allowed.add(`.${cctld}`);
    allowed.add(cctld);
  }
  return allowed;
}

/**
 * Extract cookies from Playwright storageState with domain priority.
 * .google.com cookies always win over regional duplicates.
 */
function extractCookiesWithPriority(
  rawCookies: PlaywrightCookie[],
  appDomain: string,
): Record<string, string> {
  const allowed = buildAllowedDomains(appDomain);
  const result: Record<string, string> = {};
  const resultDomains: Record<string, string> = {};

  for (const c of rawCookies) {
    const { domain, name, value } = c;
    if (!name || !allowed.has(domain)) continue;

    // .google.com always wins -- never overwrite it with a regional domain
    if (!(name in result) || domain === ".google.com") {
      result[name] = value;
      resultDomains[name] = domain;
    }
  }

  return result;
}
```

---

## 3. Full TypeScript Auth Module

### 3a. `auth.ts` -- Load/Save auth.json, env var override, chmod 600

```typescript
import { readFile, writeFile, mkdir, chmod, unlink, access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { AuthError } from "./exceptions.js";

export interface AuthConfig {
  /** Config directory: ~/.config/cli-web-<app>/ */
  configDir: string;
  /** Auth file path: ~/.config/cli-web-<app>/auth.json */
  authFile: string;
  /** Env var name: CLI_WEB_<APP>_AUTH_JSON */
  envVar: string;
  /** CLI name for error messages: cli-web-<app> */
  cliName: string;
}

/**
 * Create auth config for a given app name.
 * Follows the convention: ~/.config/cli-web-<app>/auth.json
 */
export function createAuthConfig(appName: string): AuthConfig {
  const configDir = join(homedir(), ".config", `cli-web-${appName}`);
  return {
    configDir,
    authFile: join(configDir, "auth.json"),
    envVar: `CLI_WEB_${appName.toUpperCase().replace(/-/g, "_")}_AUTH_JSON`,
    cliName: `cli-web-${appName}`,
  };
}

/**
 * Ensure config directory exists with correct permissions.
 */
async function ensureConfigDir(config: AuthConfig): Promise<void> {
  await mkdir(config.configDir, { recursive: true });
}

/**
 * Save auth data to auth.json with chmod 600.
 */
export async function saveAuth(
  config: AuthConfig,
  data: Record<string, unknown>,
): Promise<string> {
  await ensureConfigDir(config);
  const json = JSON.stringify(data, null, 2);
  await writeFile(config.authFile, json, "utf-8");
  try {
    await chmod(config.authFile, 0o600);
  } catch {
    // Windows does not support Unix-style chmod -- ignore
  }
  return config.authFile;
}

/**
 * Load auth data. Checks env var first (CI/CD), then file.
 *
 * The returned shape depends on the CLI. For cookie-based CLIs it
 * contains { cookies: Record<string, string> }. For token-based CLIs
 * it may contain { access_token, cookies, ... }.
 *
 * Handles both dict format and raw Playwright list format.
 */
export async function loadAuth<T extends Record<string, unknown>>(
  config: AuthConfig,
  validate?: (data: unknown) => data is T,
): Promise<T> {
  // 1. Environment variable (CI/CD)
  const envVal = process.env[config.envVar];
  if (envVal) {
    try {
      const data = JSON.parse(envVal);
      if (!validate || validate(data)) return data as T;
    } catch {
      // Fall through to file
    }
  }

  // 2. Auth file
  try {
    await access(config.authFile);
  } catch {
    throw new AuthError(
      `Not authenticated. Run: ${config.cliName} auth login`,
      { recoverable: false },
    );
  }

  try {
    const raw = await readFile(config.authFile, "utf-8");
    const data = JSON.parse(raw);
    if (!validate || validate(data)) return data as T;
    throw new AuthError(
      `Invalid auth data format. Run: ${config.cliName} auth login`,
      { recoverable: false },
    );
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError(
      `Corrupted auth file. Run: ${config.cliName} auth login`,
      { recoverable: false },
    );
  }
}

/**
 * Clear stored auth credentials.
 */
export async function clearAuth(config: AuthConfig): Promise<void> {
  try {
    await unlink(config.authFile);
  } catch {
    // File may not exist -- that is fine
  }
}

/**
 * Check if auth credentials exist (without validating them).
 */
export async function isAuthenticated(config: AuthConfig): Promise<boolean> {
  try {
    await loadAuth(config);
    return true;
  } catch {
    return false;
  }
}
```

### 3b. `browser-login.ts` -- Playwright persistent context, Google SSO, cookie extraction

Key insight: Python CLIs use `playwright.sync_api` which wraps the JavaScript Playwright
library with a synchronous facade. In TypeScript, we use Playwright **directly** --
no wrapper layer, no event loop workarounds, no Windows `asyncio.DefaultEventLoopPolicy`
hack.

```typescript
import { chromium, type BrowserContext, type Cookie } from "playwright";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type AuthConfig, saveAuth } from "./auth.js";
import { AuthError } from "./exceptions.js";
import { extractCookiesWithPriority } from "./cookie-priority.js";

/**
 * Wait for user to press Enter in the terminal.
 * Replaces Python's input() -- works correctly in Node.js without
 * the Popen + input() race condition that plagued the Python npx approach.
 */
function waitForEnter(prompt: string): Promise<void> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

interface BrowserLoginOptions {
  /** The app's base URL (e.g., https://notebooklm.google.com) */
  baseUrl: string;
  /** Auth config for storage paths */
  config: AuthConfig;
  /** Whether to run headed (default: true) */
  headed?: boolean;
  /** Google SSO -- navigate to accounts.google.com to force .google.com cookies */
  googleSso?: boolean;
  /** App-specific domain for cookie extraction (e.g., notebooklm.google.com) */
  appDomain?: string;
}

/**
 * Open browser for user login via Playwright persistent context.
 *
 * This is the TypeScript equivalent of the Python `login_browser()` function.
 * Advantages over the Python version:
 * - No sync_playwright wrapper needed -- Playwright is native JS/TS
 * - No Windows event loop policy hack (asyncio.DefaultEventLoopPolicy)
 * - No Popen + input() race condition
 * - Direct async/await instead of synchronous blocking
 */
export async function loginBrowser(opts: BrowserLoginOptions): Promise<Record<string, string>> {
  const {
    baseUrl,
    config,
    headed = true,
    googleSso = false,
    appDomain,
  } = opts;

  const browserProfileDir = join(config.configDir, "browser-profile");
  const stateFile = join(config.configDir, "playwright-state.json");

  console.log("Opening Chromium for login...");

  const context: BrowserContext = await chromium.launchPersistentContext(
    browserProfileDir,
    {
      headless: !headed,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--password-store=basic",
      ],
      ignoreDefaultArgs: ["--enable-automation"],
    },
  );

  try {
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto(baseUrl);

    console.log("\nInstructions:");
    console.log("1. Complete the login in the browser window");
    console.log("2. Wait until you see the app homepage");
    console.log("3. Press ENTER here to save and close\n");

    await waitForEnter("[Press ENTER when logged in] ");

    // Force .google.com cookies for regional users
    if (googleSso) {
      try {
        await page.goto("https://accounts.google.com/", { waitUntil: "load" });
      } catch {
        // Redirect interrupted -- cookies are still set
      }
      try {
        await page.goto(baseUrl, { waitUntil: "load" });
      } catch {
        // Already on the app
      }
    }

    // Save storage state
    await context.storageState({ path: stateFile });
  } finally {
    await context.close();
  }

  // Parse and extract cookies
  const stateRaw = await readFile(stateFile, "utf-8");
  const state = JSON.parse(stateRaw);
  const rawCookies: Cookie[] = state.cookies ?? [];

  let cookies: Record<string, string>;
  if (googleSso && appDomain) {
    cookies = extractCookiesWithPriority(rawCookies, appDomain);
  } else {
    // Simple extraction for non-Google apps
    cookies = {};
    for (const c of rawCookies) {
      cookies[c.name] = c.value;
    }
  }

  if (Object.keys(cookies).length === 0) {
    throw new AuthError("No cookies found in browser state. Did you log in?");
  }

  await saveAuth(config, { cookies });
  console.log(`Auth saved to ${config.authFile}`);

  return cookies;
}

/**
 * Import cookies from a JSON file (manual fallback).
 * Accepts Playwright state-save format or a plain cookies array.
 */
export async function loginFromCookiesFile(
  filepath: string,
  config: AuthConfig,
  appDomain?: string,
): Promise<Record<string, string>> {
  let raw: string;
  try {
    raw = await readFile(filepath, "utf-8");
  } catch (err) {
    throw new AuthError(`Cannot read cookies file: ${err}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new AuthError("Invalid JSON in cookies file");
  }

  let rawCookies: Cookie[];
  if (data && typeof data === "object" && "cookies" in data) {
    rawCookies = (data as { cookies: Cookie[] }).cookies;
  } else if (Array.isArray(data)) {
    rawCookies = data;
  } else {
    throw new AuthError("Unrecognized format -- expected array or {cookies: [...]}");
  }

  const cookies = appDomain
    ? extractCookiesWithPriority(rawCookies, appDomain)
    : Object.fromEntries(rawCookies.map((c) => [c.name, c.value]));

  if (Object.keys(cookies).length === 0) {
    throw new AuthError("No cookies found in file");
  }

  await saveAuth(config, { cookies });
  console.log(`Auth saved to ${config.authFile} (${Object.keys(cookies).length} cookies)`);
  return cookies;
}
```

### 3c. `token-refresh.ts` -- Auto-retry on 401/403, token refresh logic

```typescript
import type { AuthConfig } from "./auth.js";
import { AuthError } from "./exceptions.js";

interface TokenSet {
  csrfToken: string;
  sessionId: string;
  buildLabel: string;
}

interface TokenRefreshConfig {
  /** Base URL for the app (e.g., https://notebooklm.google.com) */
  baseUrl: string;
  /** Regex patterns to extract tokens from homepage HTML */
  tokenPatterns: {
    csrf: RegExp;
    sessionId: RegExp;
    buildLabel: RegExp;
  };
  /** Function to make HTTP GET with cookies */
  httpGet: (url: string, cookies: Record<string, string>) => Promise<{ status: number; text: string; url: string }>;
}

/**
 * Fetch tokens from homepage HTML.
 * Google batchexecute apps embed CSRF, session ID, and build label in the
 * page source (WIZ_global_data). These rotate every few hours but the
 * cookies remain valid for 24-48h.
 */
export async function fetchTokens(
  cookies: Record<string, string>,
  cfg: TokenRefreshConfig,
): Promise<TokenSet> {
  const resp = await cfg.httpGet(cfg.baseUrl + "/", cookies);

  // Check for redirect to accounts.google.com (session expired)
  if (resp.url.includes("accounts.google.com") || resp.url.toLowerCase().includes("signin")) {
    throw new AuthError("Session expired -- cookies need refresh via browser login");
  }

  const csrfMatch = resp.text.match(cfg.tokenPatterns.csrf);
  const sessionMatch = resp.text.match(cfg.tokenPatterns.sessionId);
  const buildMatch = resp.text.match(cfg.tokenPatterns.buildLabel);

  if (!csrfMatch || !sessionMatch || !buildMatch) {
    throw new AuthError(
      "Could not extract auth tokens from homepage. Session may have expired.",
    );
  }

  return {
    csrfToken: csrfMatch[1],
    sessionId: sessionMatch[1],
    buildLabel: buildMatch[1],
  };
}

/**
 * Client wrapper with automatic auth retry.
 *
 * On 401/403, refreshes tokens (re-fetches homepage) and retries once.
 * This matches the Python pattern from client-architecture-example.py:
 * - First attempt fails with 401 -> refresh tokens -> retry once
 * - Second attempt fails with 401 -> throw AuthError (cookies expired)
 */
export function withAuthRetry<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  refreshTokens: () => Promise<void>,
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs): Promise<TResult> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof AuthError && err.recoverable) {
        await refreshTokens();
        return fn(...args);
      }
      throw err;
    }
  };
}

/**
 * Standard Google batchexecute token patterns.
 * Used by stitch, notebooklm, codewiki, and future Google app CLIs.
 */
export const GOOGLE_BATCHEXECUTE_PATTERNS = {
  csrf: /"SNlM0e"\s*:\s*"([^"]+)"/,
  sessionId: /"FdrFJe"\s*:\s*"(-?[0-9]+)"/,
  buildLabel: /"cfb2h"\s*:\s*"([^"]+)"/,
};
```

---

## 4. Camoufox to Puppeteer-Extra Migration

### What Camoufox Does

Camoufox is a stealth Firefox browser built on top of Playwright's Firefox engine. The
ChatGPT CLI uses it because:

1. ChatGPT.com is behind Cloudflare **managed challenges** (page title "Just a moment...")
2. Regular Playwright Chromium gets detected and blocked
3. `curl_cffi` with `impersonate='chrome'` works for **read-only** API calls but not for
   the interactive chat/image-generation flow
4. Camoufox applies anti-fingerprinting patches at the browser engine level

Current Python usage (from `chatgpt/agent-harness/cli_web/chatgpt/core/client.py`):

```python
from camoufox.sync_api import Camoufox

with Camoufox(headless=True, humanize=True) as browser:
    page = browser.new_page()
    if cookies:
        browser.contexts[0].add_cookies(cookies)
    page.goto(target_url, wait_until="domcontentloaded", timeout=60000)
    # ... interact with ChatGPT UI via page automation
```

### TypeScript Equivalents

There are three options, in order of recommendation:

#### Option A: `playwright-extra` + stealth plugin (Recommended)

```typescript
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

// playwright-extra shares the stealth plugin ecosystem with puppeteer-extra
chromium.use(StealthPlugin());

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ...",
});
const page = await context.newPage();
// ... same Playwright API from here
```

**Pros**: Uses familiar Playwright API. Stealth plugin handles navigator.webdriver,
chrome.runtime, plugin detection, etc.

**Cons**: Chromium-based, may not evade all Cloudflare checks that Firefox can.

#### Option B: `puppeteer-extra` + stealth plugin

```typescript
import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

puppeteer.use(StealthPlugin());

const browser = await puppeteer.launch({
  headless: "new",
  args: ["--disable-blink-features=AutomationControlled"],
});
const page = await browser.newPage();
```

**Pros**: Most mature stealth ecosystem. Well-tested against Cloudflare.

**Cons**: Puppeteer API differs from Playwright -- more migration work.

#### Option C: Camoufox via subprocess (Escape hatch)

If neither stealth plugin approach works for a specific site, Camoufox can be invoked
from TypeScript as a Python subprocess that returns data via stdout JSON:

```typescript
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

async function camoufoxChat(message: string, cookies: string): Promise<string> {
  const { stdout } = await exec("python3", [
    "-c",
    `
from camoufox.sync_api import Camoufox
import json, sys
# ... chat logic, print JSON result to stdout
    `,
  ]);
  return JSON.parse(stdout);
}
```

**Pros**: Exact same stealth as Python version.

**Cons**: Requires Python runtime. Adds process overhead. Should be last resort.

### Working Example: playwright-extra Stealth Chat

```typescript
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Cookie, Page } from "playwright";

chromium.use(StealthPlugin());

interface ChatResult {
  text: string;
  conversationId: string | null;
  fileId: string | null;
}

async function sendChatMessage(
  message: string,
  cookies: Cookie[],
  conversationId?: string,
): Promise<ChatResult> {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
      "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36",
  });

  if (cookies.length > 0) {
    await context.addCookies(cookies);
  }

  const page = await context.newPage();
  const targetUrl = conversationId
    ? `https://chatgpt.com/c/${conversationId}`
    : "https://chatgpt.com";

  await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(5_000);

  // Wait for the chat input
  const textbox = page.getByRole("textbox", { name: "Chat with ChatGPT" });
  await textbox.waitFor({ state: "visible", timeout: 30_000 });

  // Type and send
  await textbox.click();
  await textbox.fill(message);
  await page.waitForTimeout(300);

  const sendBtn = page.getByRole("button", { name: "Send prompt" });
  await sendBtn.click();

  // Poll for response completion
  const maxPolls = 30;
  for (let i = 0; i < maxPolls; i++) {
    await page.waitForTimeout(2_000);
    const done = await page.evaluate(() => {
      if (document.querySelector('button[aria-label="Copy response"]')) return true;
      const msgs = document.querySelectorAll('[data-message-author-role="assistant"]');
      if (msgs.length > 0) {
        const last = msgs[msgs.length - 1];
        if ((last.textContent?.trim().length ?? 0) > 5) return true;
      }
      return false;
    });
    if (done) {
      await page.waitForTimeout(1_500);
      break;
    }
  }

  // Extract result (same JS as Python version -- it runs in the browser either way)
  const result = await page.evaluate(() => {
    const urlMatch = window.location.pathname.match(/\/c\/([a-f0-9-]+)/);
    const convId = urlMatch ? urlMatch[1] : null;

    let text = "";
    const msgs = document.querySelectorAll('[data-message-author-role="assistant"]');
    for (let i = msgs.length - 1; i >= 0; i--) {
      const md = msgs[i].querySelector(".markdown");
      if (md) {
        const t = md.textContent?.trim() ?? "";
        if (t) { text = t; break; }
      }
    }

    let fileId: string | null = null;
    const imgs = document.querySelectorAll('img[alt*="Generated image"]');
    if (imgs.length > 0) {
      const m = (imgs[imgs.length - 1] as HTMLImageElement).src?.match(/file_[0-9a-f]+/);
      if (m) fileId = m[0];
    }

    return { text, fileId, conversationId: convId };
  });

  await browser.close();
  return result;
}
```

---

## 5. REPL Skin in TypeScript

Port of the 438-line `cli-anything-web-plugin/scripts/repl_skin.py` template. Uses
`chalk` for colored output and `readline` for the REPL loop, with optional `inquirer`
for advanced prompts.

```typescript
import chalk from "chalk";
import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// ── Brand colors ──────────────────────────────────────────────────────

const BRAND_CYAN = chalk.rgb(95, 215, 215);
const BRAND_CYAN_BOLD = BRAND_CYAN.bold;
const DARK_GRAY = chalk.rgb(88, 88, 88);
const LIGHT_GRAY = chalk.rgb(188, 188, 188);
const GRAY = chalk.rgb(148, 148, 148);

const GREEN = chalk.rgb(95, 215, 135);
const YELLOW = chalk.rgb(255, 215, 0);
const RED = chalk.rgb(255, 0, 0);
const BLUE = chalk.rgb(95, 175, 255);

// ── Web app accent colors ─────────────────────────────────────────────

const ACCENT_COLORS: Record<string, chalk.Chalk> = {
  monday:     chalk.rgb(255, 175, 0),
  notion:     chalk.rgb(238, 238, 238),
  linear:     chalk.rgb(135, 95, 255),
  jira:       chalk.rgb(0, 95, 255),
  slack:      chalk.rgb(95, 0, 175),
  github:     chalk.rgb(88, 88, 88),
  figma:      chalk.rgb(255, 135, 255),
  airtable:   chalk.rgb(0, 175, 95),
  asana:      chalk.rgb(255, 0, 0),
  trello:     chalk.rgb(0, 175, 255),
  stitch:     chalk.rgb(95, 175, 255),
  notebooklm: chalk.rgb(95, 175, 255),
  chatgpt:    chalk.rgb(0, 175, 95),
  reddit:     chalk.rgb(255, 95, 0),
  hackernews: chalk.rgb(255, 95, 0),
  booking:    chalk.rgb(0, 95, 215),
  youtube:    chalk.rgb(255, 0, 0),
  futbin:     chalk.rgb(0, 175, 95),
};

const DEFAULT_ACCENT = chalk.rgb(95, 175, 255);

// ── Box drawing ───────────────────────────────────────────────────────

const BOX = {
  H: "\u2500", V: "\u2502",
  TL: "\u256D", TR: "\u256E", BL: "\u2570", BR: "\u256F",
} as const;

// ── Helpers ───────────────────────────────────────────────────────────

/** Strip ANSI escape codes for visible length calculation. */
function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

function visibleLen(text: string): number {
  return stripAnsi(text).length;
}

// ── ReplSkin class ────────────────────────────────────────────────────

export interface ReplSkinOptions {
  app: string;
  version?: string;
  historyFile?: string;
}

export class ReplSkin {
  readonly app: string;
  readonly displayName: string;
  readonly version: string;
  readonly accent: chalk.Chalk;
  readonly historyFile: string;

  private colorEnabled: boolean;
  private history: string[] = [];
  private historyIndex = -1;

  constructor(opts: ReplSkinOptions) {
    this.app = opts.app.toLowerCase().replace(/-/g, "_");
    this.displayName = opts.app.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    this.version = opts.version ?? "1.0.0";
    this.accent = ACCENT_COLORS[this.app] ?? DEFAULT_ACCENT;

    if (opts.historyFile) {
      this.historyFile = opts.historyFile;
    } else {
      const histDir = join(homedir(), `.cli-web-${this.app}`);
      mkdirSync(histDir, { recursive: true });
      this.historyFile = join(histDir, "history");
    }

    this.colorEnabled = this.detectColorSupport();
    this.loadHistory();
  }

  private detectColorSupport(): boolean {
    if (process.env.NO_COLOR) return false;
    if (process.env.CLI_WEB_NO_COLOR) return false;
    return process.stdout.isTTY ?? false;
  }

  // ── History persistence ───────────────────────────────────────────

  private loadHistory(): void {
    try {
      if (existsSync(this.historyFile)) {
        const content = readFileSync(this.historyFile, "utf-8");
        this.history = content.split("\n").filter(Boolean);
      }
    } catch {
      // Ignore read errors
    }
  }

  private saveHistory(): void {
    try {
      writeFileSync(this.historyFile, this.history.join("\n") + "\n", "utf-8");
    } catch {
      // Ignore write errors
    }
  }

  addToHistory(line: string): void {
    if (line.trim() && this.history[this.history.length - 1] !== line) {
      this.history.push(line);
      this.saveHistory();
    }
  }

  // ── Banner ────────────────────────────────────────────────────────

  printBanner(): void {
    const inner = 54;

    const boxLine = (content: string): string => {
      const pad = inner - visibleLen(content);
      const vl = DARK_GRAY(BOX.V);
      return `${vl}${content}${" ".repeat(Math.max(0, pad))}${vl}`;
    };

    const top = DARK_GRAY(`${BOX.TL}${BOX.H.repeat(inner)}${BOX.TR}`);
    const bot = DARK_GRAY(`${BOX.BL}${BOX.H.repeat(inner)}${BOX.BR}`);

    const icon = BRAND_CYAN_BOLD("\u25C6"); // diamond
    const brand = BRAND_CYAN_BOLD("cli-web");
    const dot = DARK_GRAY("\u00B7");
    const name = this.accent.bold(this.displayName);
    const title = ` ${icon}  ${brand} ${dot} ${name}`;

    const ver = ` ${DARK_GRAY(`   v${this.version}`)}`;
    const tip = ` ${DARK_GRAY("   Type help for commands, quit to exit")}`;

    console.log(top);
    console.log(boxLine(title));
    console.log(boxLine(ver));
    console.log(boxLine(""));
    console.log(boxLine(tip));
    console.log(bot);
    console.log();
  }

  // ── Prompt ────────────────────────────────────────────────────────

  prompt(context?: string): string {
    const parts: string[] = [];

    if (this.colorEnabled) {
      parts.push(`${BRAND_CYAN("\u25C6")} `);
    } else {
      parts.push("> ");
    }

    parts.push(this.accent.bold(this.app));

    if (context) {
      parts.push(` ${DARK_GRAY("[")}`);
      parts.push(LIGHT_GRAY(context));
      parts.push(DARK_GRAY("]"));
    }

    parts.push(GRAY(" \u276F "));
    return parts.join("");
  }

  // ── Messages ──────────────────────────────────────────────────────

  success(message: string): void {
    const icon = GREEN.bold("\u2713");
    console.log(`  ${icon} ${GREEN(message)}`);
  }

  error(message: string): void {
    const icon = RED.bold("\u2717");
    console.error(`  ${icon} ${RED(message)}`);
  }

  warning(message: string): void {
    const icon = YELLOW.bold("\u26A0");
    console.log(`  ${icon} ${YELLOW(message)}`);
  }

  info(message: string): void {
    const icon = BLUE("\u25CF");
    console.log(`  ${icon} ${LIGHT_GRAY(message)}`);
  }

  hint(message: string): void {
    console.log(`  ${DARK_GRAY(message)}`);
  }

  section(title: string): void {
    console.log();
    console.log(`  ${this.accent.bold(title)}`);
    console.log(`  ${DARK_GRAY(BOX.H.repeat(title.length))}`);
  }

  // ── Status display ────────────────────────────────────────────────

  status(label: string, value: string): void {
    console.log(`${GRAY(`  ${label}:`)} ${chalk.white(` ${value}`)}`);
  }

  statusBlock(items: Record<string, string>, title?: string): void {
    if (title) this.section(title);
    const maxKey = Math.max(...Object.keys(items).map((k) => k.length));
    for (const [label, value] of Object.entries(items)) {
      console.log(`${GRAY(`  ${label.padEnd(maxKey)}`)}  ${chalk.white(value)}`);
    }
  }

  progress(current: number, total: number, label?: string): void {
    const pct = total > 0 ? Math.round((current / total) * 100) : 0;
    const barWidth = 20;
    const filled = total > 0 ? Math.round((barWidth * current) / total) : 0;
    const bar = "\u2588".repeat(filled) + "\u2591".repeat(barWidth - filled);
    let text = `  ${BRAND_CYAN(bar)} ${GRAY(`${String(pct).padStart(3)}%`)}`;
    if (label) text += ` ${LIGHT_GRAY(label)}`;
    console.log(text);
  }

  // ── Table display ─────────────────────────────────────────────────

  table(headers: string[], rows: string[][], maxColWidth = 40): void {
    if (headers.length === 0) return;

    const colWidths = headers.map((h) => Math.min(h.length, maxColWidth));
    for (const row of rows) {
      for (let i = 0; i < row.length && i < colWidths.length; i++) {
        colWidths[i] = Math.min(Math.max(colWidths[i], String(row[i]).length), maxColWidth);
      }
    }

    const pad = (text: string, width: number): string => {
      const t = String(text).slice(0, width);
      return t + " ".repeat(width - t.length);
    };

    const headerCells = headers.map((h, i) => BRAND_CYAN_BOLD(pad(h, colWidths[i])));
    const sep = DARK_GRAY(` ${BOX.V} `);
    console.log(`  ${headerCells.join(sep)}`);

    const sepLine = DARK_GRAY(
      `  ${colWidths.map((w) => BOX.H.repeat(w)).join("\u2500\u2500\u2500")}`,
    );
    console.log(sepLine);

    for (const row of rows) {
      const cells = row
        .slice(0, colWidths.length)
        .map((cell, i) => LIGHT_GRAY(pad(String(cell), colWidths[i])));
      console.log(`  ${cells.join(DARK_GRAY(` ${BOX.V} `))}`);
    }
  }

  // ── Help display ──────────────────────────────────────────────────

  help(commands: Record<string, string>): void {
    this.section("Commands");
    const maxCmd = Math.max(...Object.keys(commands).map((c) => c.length));
    for (const [cmd, desc] of Object.entries(commands)) {
      console.log(`${this.accent(`  ${cmd.padEnd(maxCmd)}`)}  ${GRAY(desc)}`);
    }
    console.log();
  }

  // ── Goodbye ───────────────────────────────────────────────────────

  printGoodbye(): void {
    console.log(`\n  ${BRAND_CYAN("\u25B8")} ${GRAY("Goodbye!")}\n`);
  }

  // ── REPL loop ─────────────────────────────────────────────────────

  /**
   * Create and run a REPL loop.
   *
   * @param handler - Called for each line of input. Return false to exit.
   * @param context - Optional context string shown in the prompt.
   */
  async runRepl(
    handler: (input: string) => Promise<boolean | void>,
    context?: string,
  ): Promise<void> {
    this.printBanner();

    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: this.prompt(context),
      historySize: 1000,
    });

    rl.prompt();

    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) {
        rl.prompt();
        continue;
      }

      this.addToHistory(trimmed);

      if (trimmed === "quit" || trimmed === "exit") {
        break;
      }

      try {
        const shouldContinue = await handler(trimmed);
        if (shouldContinue === false) break;
      } catch (err) {
        this.error(err instanceof Error ? err.message : String(err));
      }

      rl.prompt();
    }

    this.printGoodbye();
    rl.close();
  }
}
```

### Dependencies

| Python Dep | TypeScript Equivalent | Notes |
|---|---|---|
| Built-in ANSI codes | `chalk` (v5+, ESM) | More ergonomic, handles NO_COLOR automatically |
| `prompt_toolkit` (optional) | `readline` (built-in) or `inquirer` | Node's readline is sufficient for basic REPL |
| `prompt_toolkit.history.FileHistory` | Manual file read/write | ~10 lines of code, no dependency needed |
| `prompt_toolkit.styles.Style` | N/A | chalk handles all styling |

---

## 6. Auth Testing

### Mocking Playwright for Browser Login Tests

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { BrowserContext, Page, Cookie } from "playwright";

// Mock playwright at the module level
vi.mock("playwright", () => {
  const mockPage = {
    goto: vi.fn().mockResolvedValue(undefined),
    waitFor: vi.fn().mockResolvedValue(undefined),
  };

  const mockContext = {
    pages: vi.fn().mockReturnValue([mockPage]),
    newPage: vi.fn().mockResolvedValue(mockPage),
    storageState: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    cookies: vi.fn().mockResolvedValue([]),
  };

  return {
    chromium: {
      launchPersistentContext: vi.fn().mockResolvedValue(mockContext),
    },
  };
});

// Mock fs operations
vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return {
    ...actual,
    readFile: vi.fn(),
    writeFile: vi.fn().mockResolvedValue(undefined),
    mkdir: vi.fn().mockResolvedValue(undefined),
    chmod: vi.fn().mockResolvedValue(undefined),
    access: vi.fn().mockResolvedValue(undefined),
    unlink: vi.fn().mockResolvedValue(undefined),
  };
});
```

### Testing Cookie Extraction with Domain Priority

```typescript
import { describe, it, expect } from "vitest";

// Assuming extractCookiesWithPriority is exported from cookie-priority.ts

describe("extractCookiesWithPriority", () => {
  it("should prefer .google.com over regional domains", () => {
    const cookies = [
      { name: "SID", value: "regional-sid", domain: ".google.co.il", path: "/" },
      { name: "SID", value: "global-sid", domain: ".google.com", path: "/" },
      { name: "HSID", value: "regional-hsid", domain: ".google.co.il", path: "/" },
    ];

    const result = extractCookiesWithPriority(cookies, "notebooklm.google.com");

    // .google.com value must win for SID
    expect(result.SID).toBe("global-sid");
    // Regional HSID should be included (no .google.com competitor)
    expect(result.HSID).toBe("regional-hsid");
  });

  it("should handle .google.com appearing before regional", () => {
    const cookies = [
      { name: "SID", value: "global-sid", domain: ".google.com", path: "/" },
      { name: "SID", value: "regional-sid", domain: ".google.de", path: "/" },
    ];

    const result = extractCookiesWithPriority(cookies, "stitch.withgoogle.com");

    // .google.com value must win regardless of order
    expect(result.SID).toBe("global-sid");
  });

  it("should filter out unrelated domains", () => {
    const cookies = [
      { name: "SID", value: "val", domain: ".google.com", path: "/" },
      { name: "_ga", value: "tracking", domain: ".youtube.com", path: "/" },
      { name: "prefs", value: "stuff", domain: ".randomsite.com", path: "/" },
    ];

    const result = extractCookiesWithPriority(cookies, "notebooklm.google.com");

    expect(result.SID).toBe("val");
    expect(result._ga).toBeUndefined();
    expect(result.prefs).toBeUndefined();
  });

  it("should handle empty cookie list", () => {
    const result = extractCookiesWithPriority([], "notebooklm.google.com");
    expect(result).toEqual({});
  });

  it("should include app-specific domain cookies", () => {
    const cookies = [
      { name: "SID", value: "val", domain: ".google.com", path: "/" },
      { name: "app_session", value: "abc", domain: ".notebooklm.google.com", path: "/" },
    ];

    const result = extractCookiesWithPriority(cookies, "notebooklm.google.com");

    expect(result.SID).toBe("val");
    expect(result.app_session).toBe("abc");
  });
});
```

### Testing Auth Load/Save

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFile, writeFile, chmod, mkdir, access } from "node:fs/promises";
import { loadAuth, saveAuth, clearAuth, createAuthConfig } from "./auth.js";
import { AuthError } from "./exceptions.js";

vi.mock("node:fs/promises");

describe("auth", () => {
  const config = createAuthConfig("test-app");

  beforeEach(() => {
    vi.resetAllMocks();
    delete process.env.CLI_WEB_TEST_APP_AUTH_JSON;
  });

  describe("loadAuth", () => {
    it("should load from env var first", async () => {
      process.env.CLI_WEB_TEST_APP_AUTH_JSON = JSON.stringify({
        cookies: { SID: "from-env" },
      });

      const result = await loadAuth(config);
      expect(result.cookies.SID).toBe("from-env");
      // Should not attempt file read
      expect(readFile).not.toHaveBeenCalled();
    });

    it("should fall back to file when env var is unset", async () => {
      vi.mocked(access).mockResolvedValue(undefined);
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({ cookies: { SID: "from-file" } }),
      );

      const result = await loadAuth(config);
      expect(result.cookies.SID).toBe("from-file");
    });

    it("should throw AuthError when no auth available", async () => {
      vi.mocked(access).mockRejectedValue(new Error("ENOENT"));

      await expect(loadAuth(config)).rejects.toThrow(AuthError);
    });
  });

  describe("saveAuth", () => {
    it("should write JSON with chmod 600", async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(writeFile).mockResolvedValue(undefined);
      vi.mocked(chmod).mockResolvedValue(undefined);

      await saveAuth(config, { cookies: { SID: "test" } });

      expect(writeFile).toHaveBeenCalledWith(
        config.authFile,
        expect.stringContaining('"SID"'),
        "utf-8",
      );
      expect(chmod).toHaveBeenCalledWith(config.authFile, 0o600);
    });
  });
});
```

### Testing Token Refresh Retry Logic

```typescript
import { describe, it, expect, vi } from "vitest";
import { withAuthRetry } from "./token-refresh.js";
import { AuthError } from "./exceptions.js";

describe("withAuthRetry", () => {
  it("should return result on first success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const refresh = vi.fn();

    const wrapped = withAuthRetry(fn, refresh);
    const result = await wrapped("arg1");

    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("should retry once on recoverable AuthError", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new AuthError("expired", { recoverable: true }))
      .mockResolvedValueOnce("ok-after-retry");
    const refresh = vi.fn().mockResolvedValue(undefined);

    const wrapped = withAuthRetry(fn, refresh);
    const result = await wrapped("arg1");

    expect(result).toBe("ok-after-retry");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("should not retry on non-recoverable AuthError", async () => {
    const err = new AuthError("bad creds", { recoverable: false });
    const fn = vi.fn().mockRejectedValue(err);
    const refresh = vi.fn();

    const wrapped = withAuthRetry(fn, refresh);
    await expect(wrapped("arg1")).rejects.toThrow("bad creds");

    expect(fn).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("should propagate non-AuthError exceptions", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("network down"));
    const refresh = vi.fn();

    const wrapped = withAuthRetry(fn, refresh);
    await expect(wrapped()).rejects.toThrow("network down");

    expect(refresh).not.toHaveBeenCalled();
  });
});
```

---

## 7. Migration Complexity Summary

### What Gets Simpler

| Area | Python Complexity | TypeScript Result |
|---|---|---|
| Playwright browser login | `sync_playwright` wrapper around JS library, Windows event loop hack, Popen race conditions | **Direct API** -- Playwright is native TS. No wrappers needed. |
| Cookie extraction | `_extract_cookies()` with manual domain filtering | Same logic, typed with `Cookie` interface from Playwright |
| Auth file I/O | `pathlib.Path`, `json.loads/dumps`, `os.chmod` | `fs/promises`, `JSON.parse/stringify`, same `chmod` |
| REPL skin | 438 lines with raw ANSI codes + optional `prompt_toolkit` | ~300 lines with `chalk` + built-in `readline` |
| Windows compat | `asyncio.DefaultEventLoopPolicy()` context manager | **Eliminated** -- Node.js has no event loop policy issue |

### What Stays the Same

- Auth file format (`auth.json` with `chmod 600`)
- Env var override pattern (`CLI_WEB_<APP>_AUTH_JSON`)
- Cookie domain priority logic (same algorithm, different language)
- Token refresh retry pattern (retry once on recoverable 401/403)
- Google batchexecute token extraction (regex on homepage HTML)

### What Gets Harder

| Area | Issue | Mitigation |
|---|---|---|
| `curl_cffi` replacement | No direct Node.js equivalent for TLS fingerprint impersonation | Use `got-scraping` (Apify) or `node-curl-impersonate`. See Unit 7 assessment. |
| Camoufox stealth | No direct Node.js port of Camoufox | `playwright-extra` + stealth plugin covers most cases. Subprocess fallback for edge cases. |
| `httpx` cookie injection | httpx makes cookie handling trivial | `undici` / `got` handle cookies differently -- need explicit cookie jar or header injection |

### Key Insight

The Python CLIs use Playwright through a Python wrapper (`playwright.sync_api`). Moving
to TypeScript means using Playwright in its **native language**. Every browser automation
pattern becomes simpler:

- `sync_playwright()` context manager becomes a direct `await chromium.launch()`
- `_windows_playwright_event_loop()` workaround is **completely eliminated**
- The Popen + input() race condition that motivated using `sync_playwright` over
  `npx @playwright/cli` is **not an issue** in Node.js (readline works correctly)
- Browser automation code (page.evaluate, page.goto, etc.) is **identical** -- it is
  already JavaScript running inside the browser page

The auth module is one of the strongest arguments for the TypeScript rewrite.
