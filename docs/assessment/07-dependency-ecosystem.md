# 07 - Dependency & Ecosystem Deep Dive

> Python-to-TypeScript migration feasibility for all dependencies used across the 14 generated CLIs.

---

## 1. Complete Dependency Inventory

### Third-Party Runtime Dependencies

| Python Package | Used By (CLIs) | Count | Role |
|---|---|---|---|
| **click** | All 14 | 14/14 | CLI framework: command groups, options, arguments, help text, `invoke_without_command` for REPL default |
| **httpx** | futbin, hackernews, youtube, gh-trending, stitch, notebooklm, codewiki | 7/14 | Async/sync HTTP client with connection pooling, timeouts, retries |
| **curl_cffi** | booking, chatgpt, pexels, producthunt, reddit, unsplash | 6/14 | Chrome TLS fingerprint impersonation to bypass bot detection (Cloudflare, AWS WAF) |
| **rich** | futbin, booking, chatgpt, codewiki, gai, hackernews, notebooklm, reddit, stitch, unsplash | 10/14 | Terminal UI: Console, Table, Panel, Text, Markdown rendering, Progress bars |
| **prompt_toolkit** | All 14 (via repl_skin.py; 12 declare in setup.py, 2 use via lazy import only) | 14/14 | REPL input: PromptSession, FileHistory, AutoSuggestFromHistory, styled prompts |
| **beautifulsoup4** | futbin, gh-trending, booking, producthunt | 4/14 | HTML parsing for SSR scraping |
| **playwright** | gai (runtime), stitch (auth), notebooklm (auth), booking (auth), hackernews (auth), chatgpt (auth), reddit (auth) | 7/14 | Browser automation: auth login flows, headless rendering (gai) |
| **camoufox** | chatgpt | 1/14 | Stealth Firefox for Cloudflare managed challenge bypass |

### Dev/Test Dependencies

| Python Package | Used By | Count | Role |
|---|---|---|---|
| **pytest** | All 14 | 14/14 | Test runner for unit + E2E + subprocess tests |
| **click.testing.CliRunner** | youtube, reddit, unsplash | 3/14 | In-process CLI invocation for unit tests |
| **setuptools** | All 14 | 14/14 | Package building with `find_namespace_packages` |

### Standard Library Dependencies (Heavily Used)

| Module | Purpose | TS Equivalent |
|---|---|---|
| `json` | JSON serialization | Built-in `JSON` |
| `pathlib.Path` | File system paths | `node:path` + `node:fs` |
| `os` | Environment vars, file permissions | `node:os`, `node:fs` |
| `sys` | Exit codes, stderr | `process` global |
| `time` | Sleep, timestamps | `setTimeout`, `Date.now()` |
| `re` | Regular expressions | Built-in `RegExp` |
| `dataclasses` | Data models (`@dataclass`) | TypeScript `interface` / `class` |
| `typing` | Type hints | Native TypeScript types |
| `datetime` | Date/time handling | `Date`, or `date-fns`/`dayjs` |
| `urllib.parse` | URL encoding | `URLSearchParams`, `URL` |
| `asyncio` | Event loop (Windows fix for Playwright) | Not needed (Node has own event loop) |
| `subprocess` | CLI subprocess tests | `node:child_process` |
| `html` | HTML entity decoding | `he` package or built-in |
| `hashlib` | Hashing (not observed in CLI code) | `node:crypto` |
| `base64` | Base64 encoding (not observed in CLI code) | `Buffer.from().toString('base64')` |
| `shutil` | File operations in tests | `node:fs` |
| `collections` | OrderedDict, defaultdict | `Map`, plain objects |
| `functools` | Decorators | Higher-order functions |
| `logging` | Structured logging | `pino` or `winston` |
| `struct` | Binary packing (not observed in CLI code) | `Buffer` / `DataView` |

---

## 2. Dependency Migration Matrix

| Python Package | Count | TypeScript Equivalent | Maturity (1-5) | API Parity (1-5) | Risk | Notes |
|---|---|---|---|---|---|---|
| click | 14/14 | **Commander.js** | 5 | 4 | GREEN | Commander.js is the standard. Slight difference: no built-in `invoke_without_command` for REPL default; requires custom logic. See framework comparison below. |
| httpx | 7/14 | **undici** / native `fetch` | 5 | 5 | GREEN | Node 20+ has built-in fetch. undici adds connection pooling, retries, timeouts. Full parity. |
| curl_cffi | 6/14 | **tls-client** (Go+Node bindings) | 3 | 3 | RED | Critical gap. See detailed analysis in Section 3. |
| rich | 10/14 | **chalk + cli-table3 + ora + marked-terminal** | 5/5/5/4 | 3 | YELLOW | No single equivalent. Must compose 3-4 packages. Rich's Console + Table + Panel + Markdown + Progress is one import; TS needs multiple. See Section 3. |
| prompt_toolkit | 14/14 | **@inquirer/prompts** / **readline** | 5 | 3 | YELLOW | prompt_toolkit has styled prompts, history, auto-suggest all built in. Node's readline is basic; inquirer/prompts is more capable but architecturally different. |
| beautifulsoup4 | 4/14 | **cheerio** | 5 | 5 | GREEN | cheerio is the direct equivalent. jQuery-like API for HTML parsing. Mature, widely used. |
| playwright | 7/14 | **playwright** (same package) | 5 | 5 | GREEN | Playwright has first-class Node.js support. The Python API was ported FROM the Node original. Parity is essentially 100%. |
| camoufox | 1/14 | **puppeteer-extra-plugin-stealth** or **rebrowser-patches** | 4 | 3 | YELLOW | camoufox wraps a patched Firefox. TS alternatives exist but use different browsers. See Section 3. |
| pytest | 14/14 | **vitest** / **jest** | 5 | 5 | GREEN | vitest is the modern standard. Full feature parity with fixtures, parametrize, etc. |
| setuptools | 14/14 | **package.json** + **tsup** / **esbuild** | 5 | 5 | GREEN | npm/package.json is the native equivalent. `bin` field replaces `console_scripts`. |

---

## 3. Critical Gap Analysis

### 3.1 curl_cffi -- Chrome TLS Fingerprint Impersonation (6 CLIs)

**Why it matters**: 6 of 14 CLIs (booking, chatgpt, pexels, producthunt, reddit, unsplash) use `curl_cffi` with `impersonate="chrome"` to bypass bot detection. Without this capability, these CLIs would get 403/Cloudflare challenges.

**How it works in Python**:
```python
from curl_cffi import requests as curl_requests
session = curl_requests.Session(impersonate="chrome131", timeout=60)
resp = session.get("https://example.com", headers=headers)
```
curl_cffi links against curl-impersonate (a fork of libcurl with Chrome's TLS fingerprint), making HTTP requests that are indistinguishable from Chrome at the TLS layer (JA3/JA4 fingerprint, HTTP/2 settings, ALPN).

**TypeScript alternatives evaluated**:

| Option | How it works | Pros | Cons | Viability |
|---|---|---|---|---|
| **tls-client** (npm: `tls-client`) | Go binary with Node.js bindings, based on utls | Chrome/Firefox/Safari TLS fingerprints, HTTP/2 | Requires CGo binary distribution, ~15MB native addon, less maintained than curl_cffi | BEST OPTION |
| **node-curl-impersonate** | Node bindings for curl-impersonate | Same engine as curl_cffi | Very small community, sparse docs, native compilation required | POSSIBLE |
| **got** + custom TLS | got HTTP client with manual TLS options | Pure JS, no native deps | Cannot fully replicate Chrome JA3 fingerprint; Node's TLS stack doesn't expose enough knobs | INSUFFICIENT |
| **undici** + custom dispatcher | Custom undici connector with TLS tweaks | Built into Node | Same TLS limitation as `got`; Node's `tls.connect` doesn't control cipher suite ordering at the JA3 level | INSUFFICIENT |
| **Puppeteer/Playwright for all requests** | Route all HTTP through a real browser | Perfect fingerprint by definition | Extremely slow, heavy memory, not practical for CLI tool | IMPRACTICAL |

**Recommendation**: Use **tls-client** for Node.js. It provides the closest equivalent to curl_cffi. The Go binary distribution adds complexity but is the only way to get accurate TLS fingerprinting in a Node environment.

**Example with tls-client**:
```typescript
import { Session } from "tls-client";

const session = new Session({ clientIdentifier: "chrome_131" });
const resp = await session.get("https://example.com", {
  headers: { "User-Agent": "Mozilla/5.0 ..." },
});
```

**Risk mitigation**: If tls-client proves too fragile, the fallback is to use Playwright for the 6 affected CLIs (browser-based requests). This works but is slower and heavier.

---

### 3.2 camoufox -- Stealth Firefox (1 CLI: chatgpt)

**Why it matters**: ChatGPT's web interface uses Cloudflare managed challenges that detect both curl_cffi and standard Playwright. camoufox provides a patched Firefox binary that passes these checks.

**How it works in Python**:
```python
from camoufox.sync_api import Camoufox
with Camoufox(headless=True, humanize=True) as browser:
    page = browser.new_page()
    page.goto("https://chatgpt.com")
```

**TypeScript alternatives evaluated**:

| Option | How it works | Pros | Cons | Viability |
|---|---|---|---|---|
| **puppeteer-extra-plugin-stealth** | Puppeteer with stealth patches (evasion scripts) | Mature, widely used, pure JS | Chromium-based; some Cloudflare configs detect it | GOOD |
| **rebrowser-patches** | Patches for Playwright/Puppeteer that fix detection vectors | Works with existing Playwright code | Newer, smaller community | GOOD |
| **playwright-extra** | Plugin system for Playwright (like puppeteer-extra) | Stealth plugin available, uses Playwright API | Less mature than puppeteer-extra | MODERATE |
| **undetected-playwright** (npm) | Community patches for Playwright detection bypass | Direct Playwright integration | Small community, may lag behind detection updates | MODERATE |
| **Real Firefox profile via Playwright** | `playwright.firefox.launch` with persistent user data dir | No patches needed if user logs in manually | Doesn't solve headless detection | PARTIAL |

**Recommendation**: Use **puppeteer-extra-plugin-stealth** as the primary option, with **rebrowser-patches** as fallback. The chatgpt CLI is the only one requiring this level of stealth, so the impact is contained.

---

### 3.3 Rich -- Terminal UI (10 CLIs)

**Why it matters**: Rich provides a unified API for Console output, Tables, Panels, Markdown rendering, Progress bars, and styled Text. In Python, `from rich.console import Console` gives you all of this. In TypeScript, no single package matches Rich's breadth.

**Rich features used across CLIs**:
- `rich.console.Console` -- styled output, stderr handling (futbin, stitch, unsplash, reddit, chatgpt, codewiki, gai)
- `rich.table.Table` -- tabular data display (futbin, stitch, unsplash, reddit)
- `rich.panel.Panel` -- bordered content boxes (futbin, gai)
- `rich.markdown.Markdown` -- terminal markdown rendering (chatgpt, codewiki, gai)
- `rich.progress.Progress` -- progress bars for long operations (futbin)
- `rich.text.Text` -- styled inline text (gai)

Note: 10 CLIs declare rich in setup.py; 7 actively import rich modules in code. The remaining 3 (booking, hackernews, notebooklm) declare the dependency but have not yet added rich-based output formatting.

**TypeScript composition strategy**:

| Rich Feature | TS Package | npm Weekly Downloads | Size |
|---|---|---|---|
| Colors/styling | **chalk** v5 | ~200M | 6 KB |
| Tables | **cli-table3** | ~10M | 25 KB |
| Spinners | **ora** v8 | ~15M | 12 KB |
| Progress bars | **cli-progress** | ~2M | 15 KB |
| Markdown rendering | **marked-terminal** + **marked** | ~5M | 40 KB |
| Panels/boxes | **boxen** | ~15M | 8 KB |

**Alternative: unified packages**:
- **ink** (React for CLI) -- Can handle all of the above but requires React paradigm, which is a major architectural shift. Not recommended for generated CLIs.
- **clack** (@clack/prompts) -- Beautiful prompts and spinners but limited table/markdown support.

**Recommendation**: Create a thin wrapper module (e.g., `lib/output.ts`) that composes chalk + cli-table3 + ora + boxen + marked-terminal behind a unified API similar to the current `output.py` pattern. This is more code than Python's `import rich` but functionally equivalent.

---

### 3.4 prompt_toolkit -- REPL Input (14 CLIs)

**Why it matters**: Every CLI uses prompt_toolkit via `repl_skin.py` for the interactive REPL mode. Features used: `PromptSession`, `FileHistory`, `AutoSuggestFromHistory`, styled prompts via `FormattedText`, and custom `Style`.

**TypeScript alternatives**:

| Option | History | Auto-suggest | Styled prompts | Viability |
|---|---|---|---|---|
| **readline** (built-in) | Yes (basic) | No | No | MINIMAL |
| **@inquirer/prompts** | No built-in | No | Yes (themes) | PARTIAL |
| **@clack/prompts** | No built-in | No | Yes (beautiful) | PARTIAL |
| **vorpal** | Yes | Yes (commands) | Limited | STALE |
| Custom with **readline** + **chalk** | Yes (manual) | Possible (manual) | Yes (manual) | FULL but manual |

**Recommendation**: Build a custom REPL module using Node's built-in `readline` with `readline.createInterface({ history })`, plus chalk for prompt styling. Auto-suggest from history requires ~50 lines of custom code (listen to keystrokes, match against history). This is achievable but loses prompt_toolkit's polish out of the box.

---

## 4. Recommended TypeScript Stack

### Production Dependencies

```json
{
  "dependencies": {
    "commander": "^13.0.0",
    "chalk": "^5.4.0",
    "cli-table3": "^0.6.5",
    "ora": "^8.2.0",
    "boxen": "^8.0.1",
    "marked": "^15.0.0",
    "marked-terminal": "^7.3.0",
    "cheerio": "^1.0.0",
    "playwright": "^1.50.0"
  },
  "optionalDependencies": {
    "tls-client": "^1.8.0"
  }
}
```

### Per-CLI Conditional Dependencies

| Dependency | When to include | Replaces |
|---|---|---|
| `cheerio` | CLI scrapes HTML (futbin, gh-trending, booking, producthunt) | `beautifulsoup4` |
| `tls-client` | CLI needs bot bypass (booking, chatgpt, pexels, producthunt, reddit, unsplash) | `curl_cffi` |
| `playwright` | CLI needs browser auth or rendering (gai, stitch, notebooklm, booking, hackernews, chatgpt, reddit) | `playwright` (same) |
| `puppeteer-extra` + `puppeteer-extra-plugin-stealth` | CLI needs stealth browser (chatgpt only) | `camoufox` |

**Note**: CLIs using only `httpx` (futbin, hackernews, youtube, gh-trending, stitch, notebooklm, codewiki) need no HTTP dependency beyond Node's built-in `fetch`/`undici`.

### Dev Dependencies

```json
{
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "tsup": "^8.4.0",
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0"
  }
}
```

---

## 5. Bundle Size Analysis

### Python CLI (typical: futbin)

| Package | Installed Size |
|---|---|
| click | ~0.5 MB |
| httpx + httpcore + h11 + anyio + sniffio | ~3 MB |
| beautifulsoup4 + soupsieve | ~1.5 MB |
| rich + pygments + markdown-it-py | ~8 MB |
| prompt_toolkit + wcwidth | ~4 MB |
| **Total (pip install)** | **~17 MB** |

### TypeScript CLI (equivalent: futbin)

| Package | Installed Size (node_modules) |
|---|---|
| commander | ~0.3 MB |
| chalk (v5, ESM) | ~0.04 MB |
| cli-table3 + string-width + strip-ansi | ~0.5 MB |
| ora + cli-spinners + log-symbols | ~0.3 MB |
| cheerio + htmlparser2 + domhandler + domutils | ~2 MB |
| boxen + widest-line + cli-boxes | ~0.2 MB |
| marked + marked-terminal | ~1 MB |
| **Total (node_modules)** | **~4.3 MB** |

### With tls-client (for anti-bot CLIs)

| Addition | Size |
|---|---|
| tls-client (Go binary + bindings) | ~15 MB |
| **Total with tls-client** | **~19 MB** |

### With Playwright (for browser CLIs)

| Addition | Size |
|---|---|
| playwright (library only) | ~5 MB |
| Chromium browser binary | ~150 MB |
| **Total with playwright** | **~155 MB** |

**Summary**: Base TypeScript CLIs are significantly smaller (~4 MB vs ~17 MB). CLIs needing tls-client are comparable. CLIs needing Playwright are the same size in both languages (the browser binary dominates).

### Compiled Binary Option

TypeScript CLIs can be compiled to standalone binaries using `pkg`, `bun build --compile`, or `esbuild` + `sea` (Node 22 single executable apps). This eliminates the `node_modules` directory entirely:

| Approach | Output size | Startup time |
|---|---|---|
| bun build --compile | ~50-80 MB (includes runtime) | ~50ms |
| Node SEA | ~40-60 MB | ~80ms |
| esbuild bundle (requires Node) | ~1-3 MB | ~100ms |

---

## 6. Risk Summary

### GREEN -- Straightforward Port

| Dependency | Confidence | Notes |
|---|---|---|
| click -> Commander.js | HIGH | Commander.js is mature, widely used. Minor differences in `invoke_without_command` require ~20 lines of custom code per CLI. |
| httpx -> native fetch / undici | HIGH | Node 20+ fetch is excellent. For advanced features (connection pooling, interceptors), undici is available. |
| beautifulsoup4 -> cheerio | HIGH | API is different (jQuery vs Python) but cheerio is the standard for server-side HTML parsing in Node. Well-documented migration path. |
| playwright -> playwright | HIGH | Same project, Node is the primary target. Python API was auto-generated from the Node API. Every feature available. |
| pytest -> vitest | HIGH | vitest is the modern standard. Fixtures, mocking, parametrize all available. Test patterns translate directly. |
| setuptools -> package.json + tsup | HIGH | Native npm packaging. `bin` field in package.json replaces `console_scripts`. |

### YELLOW -- Equivalent Exists With Trade-offs

| Dependency | Confidence | Key Trade-off |
|---|---|---|
| rich -> chalk+cli-table3+ora+boxen+marked-terminal | MEDIUM | No single import. Must compose 4-5 packages behind a wrapper. More boilerplate in generated code. Rich's `Console` object pattern (print to stderr, capture, etc.) needs manual implementation. |
| prompt_toolkit -> readline + custom code | MEDIUM | Node readline is less featureful. Auto-suggest from history, styled multi-line prompts, and custom key bindings require manual implementation (~100-150 lines). |
| camoufox -> puppeteer-extra-plugin-stealth | MEDIUM | Different browser engine (Chromium vs Firefox). May not bypass all the same detections. Only affects 1 CLI (chatgpt). |

### RED -- No Good Equivalent, Migration Risk

| Dependency | Confidence | Blocking? | Mitigation |
|---|---|---|---|
| curl_cffi -> tls-client | LOW-MEDIUM | **Potentially blocking for 6 CLIs** | tls-client exists but is less battle-tested than curl_cffi. Requires native Go binary distribution. If it fails to bypass specific sites, fallback is Playwright-based requests (slow but works). Alternative: maintain a small Python microservice that proxies requests through curl_cffi for the hardest cases. |

---

## Appendix A: Per-CLI Dependency Profile

| CLI | click | httpx | curl_cffi | rich | prompt_toolkit | bs4 | playwright | camoufox | TS Complexity |
|---|---|---|---|---|---|---|---|---|---|
| futbin | x | x | - | x | x | x | - | - | LOW |
| hackernews | x | x | - | x | x | - | x (auth) | - | LOW |
| youtube | x | x | - | - | x | - | - | - | LOW |
| gh-trending | x | x | - | - | x | x | - | - | LOW |
| stitch | x | x | - | x | x | - | x (auth) | - | LOW |
| notebooklm | x | x | - | x | x | - | x (auth) | - | LOW |
| codewiki | x | x | - | x | x | - | - | - | LOW |
| gai | x | - | - | x | x | - | x (runtime) | - | MEDIUM |
| booking | x | - | x | x | x | x | x (auth) | - | HIGH |
| chatgpt | x | - | x | x | x | - | x (auth) | x | HIGH |
| pexels | x | - | x | - | x | - | - | - | MEDIUM |
| producthunt | x | - | x | - | x | x | - | - | MEDIUM |
| reddit | x | - | x | x | x | - | x (auth) | - | MEDIUM |
| unsplash | x | - | x | x | x | - | - | - | MEDIUM |

**LOW** = All dependencies have GREEN equivalents.
**MEDIUM** = Uses curl_cffi but no browser auth complexity.
**HIGH** = Uses curl_cffi + browser auth + potential stealth requirements.

---

## Appendix B: CLI Framework Comparison

The task specifies evaluating Commander.js, oclif, and yargs as Click replacements.

| Feature | Click (Python) | Commander.js | oclif | yargs |
|---|---|---|---|---|
| Command groups | `@click.group()` | `.command()` nesting | Plugin-based commands | `.command()` |
| Options/flags | `@click.option()` | `.option()` | Flags class | `.option()` |
| Arguments | `@click.argument()` | `.argument()` | Args class | `.positional()` |
| Help generation | Automatic | Automatic | Automatic | Automatic |
| invoke_without_command | Built-in | Manual (check args) | Not applicable | Manual |
| REPL mode | Manual + prompt_toolkit | Manual + readline | Not built-in | Not built-in |
| --json flag pattern | Manual `@click.option` | Manual `.option` | Built-in `--json` | Manual |
| Plugin architecture | No | No | Yes (core feature) | No |
| TypeScript support | N/A | Full | Full (TS-first) | @types/yargs |
| Bundle size | N/A | 55 KB | 5+ MB (framework) | 180 KB |
| Weekly npm downloads | N/A | ~120M | ~2M | ~90M |

**Recommendation**: **Commander.js** is the best fit.
- It matches Click's philosophy (decorator-like chaining, automatic help).
- It is the most widely used CLI framework in Node.js.
- It is lightweight (55 KB vs oclif's 5+ MB framework overhead).
- oclif is better for large CLI projects with plugin systems (like Salesforce CLI) but is overkill for generated single-purpose CLIs.
- yargs is viable but Commander.js has a cleaner API that maps more naturally from Click.
