# Generated CLI Pattern Catalog

Assessment of all 14 generated CLIs and their TypeScript migration feasibility.

## 1. Pattern Matrix

| CLI | Protocol | HTTP Client | Auth Type | Cmd Count | Dependencies | TS Feasibility (1-5) |
|-----|----------|-------------|-----------|-----------|--------------|----------------------|
| gh-trending | HTML scraping | httpx | None | 2 | httpx, bs4, prompt_toolkit | 5 |
| youtube | InnerTube REST (POST) | httpx | None | 4 | httpx, prompt_toolkit | 5 |
| codewiki | batchexecute RPC | httpx | None | 7 | httpx, rich | 4 |
| hackernews | REST (Firebase + Algolia) | httpx | Cookie (HN user) | 6 | httpx, rich, prompt_toolkit | 5 |
| futbin | HTML + JSON API | httpx | None | 6 | httpx, bs4, rich, prompt_toolkit | 4 |
| unsplash | REST (/napi/) | curl_cffi | None | 5 | curl_cffi, rich, prompt_toolkit | 3 |
| reddit | REST (.json + OAuth) | curl_cffi | OAuth Bearer (browser login) | 8 | curl_cffi, rich, prompt_toolkit, playwright | 3 |
| pexels | SSR + __NEXT_DATA__ | curl_cffi | None | 4 | curl_cffi, prompt_toolkit | 3 |
| producthunt | HTML scraping | curl_cffi | None | 2 | curl_cffi, bs4, prompt_toolkit | 3 |
| gai | Browser-rendered | playwright | None | 1 | playwright, rich, prompt_toolkit | 4 |
| stitch | batchexecute RPC | httpx | Google SSO (cookies) | 4 | httpx, rich, prompt_toolkit, playwright | 3 |
| notebooklm | batchexecute RPC | httpx | Google SSO (cookies) | 4 | httpx, rich, prompt_toolkit, playwright | 3 |
| booking | GraphQL + HTML | curl_cffi | WAF cookies (browser) | 3 | curl_cffi, bs4, rich, prompt_toolkit, playwright | 2 |
| chatgpt | REST + browser | curl_cffi + camoufox | OpenAI SSO (browser) | 5 | curl_cffi, camoufox, rich, playwright | 1 |

### Column Definitions

- **Cmd Count**: Number of command files (resource groups), not individual subcommands.
- **TS Feasibility**: 1 = very hard (blocking gaps), 2 = hard (significant gaps), 3 = moderate (workarounds needed), 4 = straightforward (minor gaps), 5 = trivial (direct equivalents exist).

## 2. Per-CLI Detailed Analysis

### gh-trending (Feasibility: 5/5)

**Client pattern**: httpx GET requests to github.com/trending, HTML parsed with BeautifulSoup. No auth, no API keys. Simple request/response with CSS selector parsing.

**TS equivalents**: undici (or native fetch) + cheerio. Direct 1:1 mapping. The PoC in this assessment demonstrates this port fully (see Section 5).

**Commands**: `repos list`, `developers list` -- both read-only with optional language/since filters.

### youtube (Feasibility: 5/5)

**Client pattern**: httpx POST to InnerTube API (`youtube.com/youtubei/v1/`). No auth. Sends a fixed `INNERTUBE_CONTEXT` object with every request. Responses are deeply nested JSON.

**TS equivalents**: Native fetch with JSON POST. The InnerTube context object maps directly. Response parsing involves navigating nested objects, which TypeScript handles with optional chaining (`?.`).

**Commands**: `search`, `video get`, `trending list`, `channel get` -- all read-only.

### hackernews (Feasibility: 5/5)

**Client pattern**: httpx GET to Firebase API (`hacker-news.firebaseio.com/v0`) for stories/items and Algolia (`hn.algolia.com/api/v1`) for search. Cookie-based auth for write operations (upvote, submit, comment) via direct POST to `news.ycombinator.com`. Parallel item fetching via `asyncio.gather`.

**TS equivalents**: Native fetch for all three endpoints. `Promise.all()` replaces `asyncio.gather`. Cookie auth is simple header injection. The auth flow uses httpx POST form submission (not browser-based), which maps directly to fetch.

**Commands**: `stories top/new/best/ask/show/job`, `stories get`, `search`, `user get`, `auth login/status/logout`, `actions upvote/submit/comment`.

### codewiki (Feasibility: 4/5)

**Client pattern**: httpx POST to Google batchexecute endpoint. No auth required (public API). Uses the RPC codec (encoder.py, decoder.py, types.py) to serialize requests and deserialize responses.

**TS equivalent**: The batchexecute codec is pure string/JSON manipulation -- it can be ported to TypeScript without any library dependency. The codec handles: URL encoding of `f.req` parameter, stripping anti-XSSI prefix (`)]}'`), chunked response parsing with `JSON.parse`, and double-JSON decoding of `wrb.fr` results.

**Minor gap**: The batchexecute decoder uses Python's `json.JSONDecoder.raw_decode` for stream parsing. TypeScript has no built-in equivalent, but a simple regex-based or index-tracking parser can replicate it (the response format is well-defined).

**Commands**: `repos featured/search/get`, `wiki sections/get`, `chat ask`.

### futbin (Feasibility: 4/5)

**Client pattern**: httpx with explicit rate limiting (0.5s delay between requests). Mix of JSON API (`/players/search`) and HTML scraping (player pages, SBC pages). BeautifulSoup for parsing. Complex data models for players, SBCs, evolutions, market data.

**TS equivalent**: fetch + cheerio. Rate limiting is a simple `setTimeout` wrapper. The coin value parser (`1.2M`, `150K`) maps trivially to TypeScript.

**Minor gap**: The CLI has extensive market analysis logic (arbitrage, undervalued scans, price trend detection) that would require careful porting of business logic. Not a framework gap, just volume.

**Commands**: `players search/get/compare`, `sbc list/get`, `evolutions list`, `market analyze/scan/prices`, `config`.

### gai (Feasibility: 4/5)

**Client pattern**: Full Playwright browser automation. Launches headless Chromium, navigates to Google AI Mode, submits queries, waits for AI response completion via DOM selectors, extracts answer text and sources from page elements.

**TS equivalent**: Playwright has a first-class TypeScript/Node.js API (`@playwright/test` or `playwright` package). The Python `sync_playwright()` maps to `playwright.chromium.launch()`. All selector-based operations (`page.querySelector`, `page.waitForSelector`) have identical APIs.

**Minor gap**: The Python version uses synchronous Playwright API. TypeScript Playwright is async-first, which is actually more natural in Node.js. The Windows event loop fix is not needed.

**Commands**: `search` (with follow-up support) -- single command, read-only.

### unsplash (Feasibility: 3/5)

**Client pattern**: curl_cffi with `impersonate="chrome131"` session to `/napi/` internal endpoints. Pure REST JSON API, no HTML parsing. No auth.

**TS gap**: The `/napi/` endpoints require browser-like TLS fingerprints. Plain fetch or undici will likely get blocked. See Section 3 for curl_cffi gap analysis.

**Commands**: `photos search/get/random/statistics`, `collections list/get`, `topics list/get`, `users get/photos`.

### reddit (Feasibility: 3/5)

**Client pattern**: curl_cffi session with Chrome impersonation. Two API layers: public `.json` API (append `.json` to Reddit URLs) and OAuth API (`oauth.reddit.com`) with Bearer token. Auth via browser-based Reddit login using Playwright, extracting `token_v2` cookie.

**TS gap**: Same curl_cffi TLS impersonation gap. Additionally, the OAuth flow requires browser automation (Playwright, which does have a TS API). The dual API layer (public + OAuth) adds complexity but not a framework gap.

**Commands**: `feed top/hot/new/rising`, `post get`, `subreddit info/hot/new`, `search`, `user profile/posts/comments`, `me`, `actions vote/comment/submit/save/subscribe`, `auth login/status/logout`.

### pexels (Feasibility: 3/5)

**Client pattern**: curl_cffi GET requests to pexels.com SSR pages, parsing `__NEXT_DATA__` JSON from `<script>` tags. Also uses JSON API endpoints for suggestions.

**TS gap**: curl_cffi for Cloudflare bypass. The `__NEXT_DATA__` parsing itself is simple regex + JSON.parse. If TLS fingerprinting can be solved, the rest maps directly.

**Commands**: `photos search/get`, `videos search/get`, `collections list/get`, `users get`.

### producthunt (Feasibility: 3/5)

**Client pattern**: curl_cffi session with `impersonate="chrome131"` for Cloudflare bypass. Pure HTML scraping with BeautifulSoup. Parses post cards from `data-test` attributes.

**TS gap**: Same curl_cffi gap. The HTML scraping maps to cheerio. Simpler than most because it's purely read-only with no auth.

**Commands**: `posts today/leaderboard/get`, `users get`.

### stitch (Feasibility: 3/5)

**Client pattern**: httpx POST to Google batchexecute endpoint with cookie auth. RPC codec for request/response encoding. Auth via Playwright browser login to Google SSO, extracting Google cookies. Token refresh via CSRF/session ID extraction from homepage HTML.

**TS gap**: The batchexecute codec ports cleanly (see codewiki analysis). The Google SSO auth flow requires Playwright (available in TS). The cookie domain priority logic (`.google.com` over regional domains) is string manipulation. httpx maps to fetch.

**Moderate gap**: Google SSO with cookie management requires careful handling of `__Secure-*` cookies, domain priority, and CSRF token extraction. All doable in TS but requires attention.

**Commands**: `projects list/get/create/rename/duplicate/delete`, `screens list/get/download`, `design create/redesign`, `auth login/status/logout`.

### notebooklm (Feasibility: 3/5)

**Client pattern**: Nearly identical to stitch -- batchexecute RPC with Google SSO cookies. Same codec, same auth pattern, same CSRF flow. Additional artifact generation (audio, video, slides, etc.) with polling for completion.

**TS gap**: Same as stitch. The artifact polling uses exponential backoff, which maps to async loops with `setTimeout`.

**Commands**: `notebooks list/get/create/delete`, `sources list/add/remove`, `chat ask`, `artifacts generate/list/get`.

### booking (Feasibility: 2/5)

**Client pattern**: Hybrid protocol -- GraphQL queries to `/dml/graphql` (via curl_cffi, no cookies needed) and SSR HTML scraping with WAF cookies. AWS WAF bypass requires specific cookie management (only `aws-waf-token`, NOT the `bkng` cookie). WAF cookies obtained via Playwright browser session.

**TS gap**: curl_cffi for TLS impersonation on GraphQL. WAF challenge handling adds complexity. The HTML scraping layer uses BeautifulSoup (maps to cheerio), but needs WAF cookies to function. A TS port would need a TLS fingerprinting solution for GraphQL AND a separate Playwright-based cookie refresh mechanism.

**Commands**: `search`, `properties get`, `auth login/status/logout`.

### chatgpt (Feasibility: 1/5)

**Client pattern**: Most complex -- hybrid of curl_cffi (for read-only REST endpoints) and camoufox (stealth Firefox via Python) for chat/image operations that trigger Cloudflare managed challenges. Auth via Playwright browser login to OpenAI SSO.

**TS gap**: Three blocking issues: (1) curl_cffi for TLS impersonation, (2) camoufox is Python-only with no TypeScript equivalent, (3) the sentinel anti-abuse token injection requires browser-level JavaScript execution in a stealth context. The camoufox gap is the most severe -- there is no Node.js stealth browser library with comparable anti-detection capabilities.

**Commands**: `chat ask`, `images generate/get/download`, `conversations list/get/delete`, `account me/models`, `auth login/status/logout`.

## 3. Gap Analysis

### Gap 1: curl_cffi TLS Impersonation (CRITICAL -- 6 CLIs)

**Affected CLIs**: reddit, booking, pexels, unsplash, producthunt, chatgpt

**What it does**: curl_cffi impersonates Chrome's TLS handshake (JA3 fingerprint, HTTP/2 settings, header order) so that anti-bot systems (Cloudflare, AWS WAF) see the request as coming from a real browser.

**TypeScript alternatives**:

| Option | Maturity | Coverage | Notes |
|--------|----------|----------|-------|
| `node-curl-impersonate` | Experimental | Partial | Node bindings for curl-impersonate. Unstable API, no Windows support. |
| `got-cjs` / `cyclotls` | Deprecated | Partial | Community TLS fingerprinting, mostly abandoned. |
| Playwright fetch interception | Stable | Full | Use Playwright to make requests through a real browser context. Heavy (launches browser), but guaranteed to pass all checks. |
| `tls-client` (npm) | Experimental | Partial | Go-based TLS client with Node FFI bindings. Works on some services. |
| Custom HTTP/2 with `undici` | Possible | None | undici does not expose TLS fingerprint control. Node's TLS stack does not support JA3 manipulation natively. |

**Recommendation**: For a TS rewrite, the most reliable path is Playwright-based request interception for anti-bot protected sites (reddit, unsplash, pexels, producthunt) with native fetch for unprotected endpoints. This trades speed for reliability. The `tls-client` npm package is a viable alternative if it matures.

**Impact**: 6 of 14 CLIs depend on this. Without a solution, these CLIs cannot be ported.

### Gap 2: camoufox Stealth Browser (CRITICAL -- 1 CLI)

**Affected CLIs**: chatgpt

**What it does**: camoufox launches a modified Firefox binary with anti-fingerprinting patches (canvas noise, WebGL spoofing, navigator override). It passes Cloudflare managed challenges that regular Playwright/Puppeteer cannot.

**TypeScript alternatives**:

| Option | Maturity | Notes |
|--------|----------|-------|
| `puppeteer-extra` + stealth plugin | Mature | Works for basic anti-bot but fails on Cloudflare managed challenges. |
| `playwright-extra` + stealth | Moderate | Same limitation as puppeteer-extra. |
| None (direct equivalent) | N/A | camoufox is a custom Firefox build. No Node.js project provides equivalent stealth. |

**Recommendation**: No viable TypeScript alternative exists. The chatgpt CLI would need to either: (a) call camoufox as a subprocess from Node.js (defeating the purpose of a TS port), (b) accept degraded functionality (no chat, images-only via REST), or (c) wait for a Node.js stealth browser to mature.

**Impact**: Only chatgpt, but it makes this CLI effectively un-portable to pure TypeScript.

### Gap 3: batchexecute RPC Codec (LOW RISK -- 3 CLIs)

**Affected CLIs**: stitch, notebooklm, codewiki

**What it does**: Encodes requests as `f.req` form data with nested JSON arrays, decodes responses by stripping anti-XSSI prefix (`)]}'`), parsing chunked JSON streams, and double-deserializing `wrb.fr` results.

**TypeScript equivalent**: Fully portable. The codec is pure string/JSON manipulation:

```typescript
// Encoder: identical logic
function encodeRequest(rpcId: string, params: unknown[], csrfToken: string): string {
  const inner = [rpcId, JSON.stringify(params), null, "generic"];
  const freq = JSON.stringify([[inner]]);
  return new URLSearchParams({ "f.req": freq, "at": csrfToken }).toString();
}

// Decoder: strip prefix + parse chunks + extract result
function stripPrefix(data: string): string {
  return data.startsWith(")]}'") ? data.slice(4).trimStart() : data;
}
```

The only minor challenge is `json.JSONDecoder.raw_decode` for stream parsing, which can be replaced by scanning for `[` characters and using `JSON.parse` with try/catch.

**Impact**: Low. This is a self-contained codec with no external dependencies.

### Gap 4: Click REPL Mode (MODERATE -- all CLIs)

**All 14 CLIs** use Click's `invoke_without_command=True` to default to an interactive REPL when no subcommand is given. The REPL uses prompt_toolkit for styled prompts, history, and auto-suggest.

**TypeScript alternatives**: Commander.js does not have built-in REPL support. The REPL would need to be implemented manually using `readline` or `@inquirer/prompts`. The `repl_skin.py` (440 lines of ANSI styling, box-drawing, table formatting) would need to be ported or replaced with a library like `ink` (React for CLI) or `chalk` + custom formatting.

**Impact**: Moderate effort per CLI, but a shared REPL library could be built once and reused across all 14 CLIs.

### Gap 5: Playwright Auth Flow (LOW RISK -- 6 CLIs)

**Affected CLIs**: stitch, notebooklm, reddit, booking, chatgpt, gai

**What it does**: Opens a browser via `sync_playwright()` for interactive login, then extracts cookies/tokens from the browser session.

**TypeScript equivalent**: Playwright has a native Node.js API. The auth flow ports directly. The `sync_playwright()` pattern becomes `await playwright.chromium.launchPersistentContext()`. Cookie extraction is identical. The Windows event loop fix (`asyncio.DefaultEventLoopPolicy`) is Python-specific and not needed in Node.js.

**Impact**: Low. Playwright is actually a better fit for TypeScript (async-first design).

## 4. Migration Difficulty Ranking

CLIs ranked from easiest to hardest to port to TypeScript:

| Rank | CLI | Difficulty | Reason |
|------|-----|------------|--------|
| 1 | gh-trending | Trivial | httpx+bs4 -> fetch+cheerio. No auth. 2 commands. PoC completed. |
| 2 | youtube | Trivial | httpx POST -> fetch. No auth. Fixed context object. 4 commands. |
| 3 | hackernews | Easy | httpx -> fetch. Cookie auth via form POST. asyncio.gather -> Promise.all. |
| 4 | codewiki | Easy | httpx -> fetch. batchexecute codec is portable. No auth. |
| 5 | gai | Easy | Playwright -> Playwright (native TS API). Single command. |
| 6 | futbin | Moderate | httpx+bs4 -> fetch+cheerio. Significant business logic to port. |
| 7 | stitch | Moderate | batchexecute codec + Google SSO auth. Both portable but need care. |
| 8 | notebooklm | Moderate | Same as stitch. Artifact polling adds backoff logic. |
| 9 | unsplash | Hard | curl_cffi dependency. Pure REST otherwise. |
| 10 | pexels | Hard | curl_cffi dependency. __NEXT_DATA__ parsing is simple otherwise. |
| 11 | producthunt | Hard | curl_cffi dependency. HTML scraping is simple otherwise. |
| 12 | reddit | Hard | curl_cffi + OAuth + Playwright auth. Complex dual-API layer. |
| 13 | booking | Very Hard | curl_cffi + GraphQL + AWS WAF + hybrid protocol. |
| 14 | chatgpt | Blocked | camoufox has no TS equivalent. curl_cffi also needed. |

### Summary Statistics

- **Trivial/Easy (ranks 1-5)**: 5 CLIs -- can be ported with standard Node.js libraries, no gaps.
- **Moderate (ranks 6-8)**: 3 CLIs -- portable but require batchexecute codec or significant business logic porting.
- **Hard (ranks 9-12)**: 4 CLIs -- blocked on curl_cffi TLS impersonation, need workaround.
- **Blocked (rank 14)**: 1 CLI -- camoufox has no TypeScript equivalent.

## 5. Proof of Concept: cli-web-gh-trending TypeScript Port

A complete working TypeScript port of `cli-web-gh-trending` is provided at:

```
docs/assessment/poc-gh-trending-ts/
```

### File Mapping (Python -> TypeScript)

| Python File | TypeScript File | Lines (Py) | Lines (TS) | Notes |
|-------------|-----------------|------------|------------|-------|
| `core/exceptions.py` | `src/exceptions.ts` | 67 | 72 | Class hierarchy maps 1:1. `to_dict()` -> `toDict()`. |
| `core/models.py` | `src/models.ts` | 54 | 72 | dataclass -> interface + factory functions. Added snake_case serializers. |
| `core/client.py` | `src/client.ts` | 242 | 237 | httpx -> undici fetch. BeautifulSoup -> cheerio. Nearly identical line count. |
| `commands/repos.py` | `src/commands/repos.ts` | 51 | 82 | Click decorators -> Commander fluent API. Inline table formatting. |
| `commands/developers.py` | `src/commands/developers.ts` | 46 | 76 | Same pattern as repos. |
| `utils/helpers.py` | `src/helpers.ts` | 55 | 41 | Shared error handling + label builder. |
| `gh_trending_cli.py` | `src/index.ts` | 118 | 32 | REPL mode omitted (Commander has no built-in REPL). |
| `utils/repl_skin.py` | (not ported) | 440 | -- | Shared REPL skin. Would be a shared library in TS. |
| `utils/output.py` | (inlined) | 98 | -- | Table formatting inlined into command files. |
| `setup.py` | `package.json` | 20 | 28 | pip -> npm. |
| -- | `tsconfig.json` | -- | 18 | TypeScript config (new file). |

### Key Differences

1. **Async by default**: Python client methods are sync; TypeScript client methods return `Promise<T>`. This is more natural for Node.js and enables concurrent fetches without `asyncio`.

2. **No REPL**: The Python CLI defaults to an interactive REPL via Click's `invoke_without_command`. The TS port uses Commander which processes subcommands directly. Adding a REPL would require `readline` or a library like `@inquirer/prompts`.

3. **HTML parsing**: BeautifulSoup's `select`/`select_one` maps to cheerio's `$("selector").find()`. The selector syntax is identical (CSS selectors). cheerio's jQuery-like API is actually more concise in some cases.

4. **Error handling**: Python uses `try/except` with typed exception classes. TypeScript uses `try/catch` with `instanceof` checks. The `toDict()` pattern works identically.

5. **Dependencies**: Python needs 4 packages (httpx, bs4, click, prompt_toolkit). TypeScript needs 4 packages (commander, cheerio, undici, chalk). Equivalent footprint.

### PoC Verdict

The gh-trending port demonstrates that simple CLIs (httpx + BeautifulSoup, no auth, no anti-bot) map to TypeScript with near-identical complexity and line count. The framework change (Click -> Commander) is the most visible difference but does not add difficulty.

## 6. Cross-Cutting Patterns

### Patterns that port cleanly to TypeScript

| Pattern | Python | TypeScript | Used By |
|---------|--------|------------|---------|
| Exception hierarchy | class inheritance | class extends | All 14 |
| JSON output (`--json`) | `json.dumps` | `JSON.stringify` | All 14 |
| HTTP client wrapper | httpx.Client | fetch/undici | 8 CLIs |
| HTML scraping | BeautifulSoup | cheerio | 6 CLIs |
| Cookie-based auth | dict -> headers | Record -> headers | 4 CLIs |
| Config file storage | `~/.config/` + json | `~/.config/` + json | 7 CLIs |
| Dataclass models | @dataclass | interface + factory | All 14 |
| Context manager client | `__enter__`/`__exit__` | try/finally or `using` | 8 CLIs |
| Exponential backoff | while + time.sleep | while + setTimeout | 3 CLIs |

### Patterns that need adaptation

| Pattern | Python | TypeScript Gap | Severity |
|---------|--------|----------------|----------|
| TLS impersonation | curl_cffi | No mature equivalent | Critical |
| Stealth browser | camoufox | No equivalent | Blocking |
| Sync Playwright | sync_playwright() | Async Playwright (easier) | None (positive) |
| Click REPL | invoke_without_command | Manual readline/inquirer | Moderate |
| Namespace packages | cli_web.* | npm workspaces or flat | Low |
| Rich tables/spinners | Rich library | ink, chalk, ora | Low |
| prompt_toolkit | PromptSession | @inquirer/prompts, readline | Moderate |

## 7. Recommendations

1. **Start with the "Trivial" tier**: Port gh-trending, youtube, and hackernews first. These validate the TypeScript CLI template without hitting any framework gaps.

2. **Build a shared CLI foundation**: The REPL skin (440 lines), error handling, and JSON output patterns are identical across all 14 CLIs. Build these once as a shared npm package.

3. **Solve curl_cffi before porting "Hard" tier**: Monitor `tls-client` (npm) and `node-curl-impersonate` maturity. Alternatively, accept Playwright-based request interception as the standard approach for anti-bot protected sites.

4. **Accept chatgpt as Python-only**: camoufox has no TypeScript path. Keep it as Python or accept reduced functionality.

5. **Port the batchexecute codec as a shared library**: The encoder/decoder is used by 3 CLIs and is pure string manipulation. Port it once to TypeScript and share it.
