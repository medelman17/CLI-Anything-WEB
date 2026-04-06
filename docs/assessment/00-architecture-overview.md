# Architecture Overview & Onboarding Guide

This document is the entry point for anyone new to the CLI-Anything-Web codebase. It covers the plugin structure, pipeline phases, data flow, generated CLI anatomy, scripts, and the full inventory of generated CLIs.

---

## 1. Plugin Structure

The plugin lives at `cli-anything-web-plugin/` and is a Claude Code plugin that generates production-grade Python CLIs for closed-source web applications by capturing live HTTP traffic.

### Directory Layout

```
cli-anything-web-plugin/
  .claude-plugin/
    plugin.json              # Plugin manifest (name, version, keywords)
  HARNESS.md                 # Core methodology SOP -- the single source of truth
  QUICKSTART.md              # Quick-start guide
  PUBLISHING.md              # Publishing instructions
  README.md                  # Plugin readme
  LICENSE                    # MIT license
  verify-plugin.sh           # Plugin validation script
  commands/                  # Slash commands (user-facing entry points)
    cli-anything-web.md      # /cli-anything-web <url> -- full pipeline
    record.md                # /record <url> -- traffic capture only
    refine.md                # /refine <app-path> -- expand existing CLI
    test.md                  # /test <app-path> -- run tests + update TEST.md
    validate.md              # /validate <app-path> -- 75-check quality audit
    list.md                  # /list -- show all generated CLIs
  skills/                    # Phase-specific skill definitions
    capture/SKILL.md         # Phase 1: site assessment + traffic recording
    methodology/SKILL.md     # Phase 2: analyze traffic + implement CLI
    boilerplate/SKILL.md     # Sub-skill: scaffold core/ modules
    testing/SKILL.md         # Phase 3: write tests + document results
    standards/SKILL.md       # Phase 4: review + publish + verify
    gap-analyzer/SKILL.md    # Utility: find missing endpoints in existing CLIs
  scripts/                   # Python/JS/Bash helper scripts
    parse-trace.py
    analyze-traffic.py
    mitmproxy-capture.py
    site-fingerprint.js
    phase-state.py
    capture-checkpoint.py
    repl_skin.py
    setup.sh
    extract-browser-cookies.py
    launch-chrome-debug.sh
  agents/                    # Review agent definitions (Phase 4)
  templates/                 # SKILL.md and README.md templates for generated CLIs
```

### Plugin Manifest

The file `.claude-plugin/plugin.json` declares the plugin identity:

| Field       | Value                                                                     |
|-------------|---------------------------------------------------------------------------|
| name        | `cli-anything-web`                                                        |
| version     | `0.1.0`                                                                   |
| description | CLI-Anything for the Web: Generate agent-native CLIs for closed-source web apps via network traffic analysis |
| license     | MIT                                                                       |
| keywords    | cli-generation, web-automation, agent-native, reverse-engineering, playwright-cli, traffic-capture |

### Key Documents

- **HARNESS.md** (~306 lines) is the core methodology document. It defines the pipeline, tool hierarchy, generated CLI structure, naming conventions, design principles, and critical rules. Every other document references it.
- **CLAUDE.md** at the repository root mirrors HARNESS.md content for Claude Code's automatic context loading and adds the full generated CLI inventory table.

### Slash Commands

| Command             | Purpose                                        | Skills Used                                  |
|---------------------|------------------------------------------------|----------------------------------------------|
| `/cli-anything-web` | Full pipeline: URL to finished CLI             | capture, methodology, testing, standards     |
| `/record`           | Capture traffic only (no CLI generation)       | capture                                      |
| `/refine`           | Add endpoints to an existing CLI               | gap-analyzer, capture, methodology           |
| `/test`             | Run tests and update TEST.md                   | testing                                      |
| `/validate`         | 75-check quality audit against HARNESS.md      | standards                                    |
| `/list`             | Show all generated/installed CLIs              | (none -- standalone)                         |

---

## 2. Four-Phase Pipeline

The pipeline is strictly ordered. Each phase has a hard gate -- prerequisites that must be met before the phase can start. There are no optional phases and no shortcuts (except for public API sites that can skip browser capture).

```
capture --> methodology --> testing --> standards --> DONE
```

### Phase 1: Capture

| Attribute     | Detail                                                                 |
|---------------|------------------------------------------------------------------------|
| Skill         | `capture` (v0.3.0)                                                    |
| What it does  | Assess the target site (framework, protection, auth, API type), open a browser via playwright-cli, record HTTP traffic, parse traces |
| Input         | Target URL                                                             |
| Output        | `<app>/traffic-capture/raw-traffic.json`, `traffic-analysis.json`, `assessment.md`, auth state file |
| Hard gate     | playwright-cli must be available (`npx @playwright/cli@latest --version` succeeds) |
| Capture modes | Default: playwright-cli tracing. Optional: `--mitmproxy` for proxy-based capture with full response bodies |
| Shortcut      | Sites with documented public REST/JSON APIs (Hacker News, Reddit, Dev.to) can skip browser capture entirely |

**Key substeps:**
1. Setup: create output directory, open browser session
2. Site fingerprint: single `run-code` call detects framework (Next.js, Nuxt, Google batchexecute), protection (Cloudflare, AWS WAF, CAPTCHA), auth requirements, iframes
3. Auth handling: if login required, user logs in manually, state is saved
4. API probe: short trace + 3-4 clicks to reveal hidden endpoints
5. Full traffic capture: profile-specific exploration (CRUD, generation, read-only)
6. Stop, save, parse: `tracing-stop` then `parse-trace.py` (auto-runs `analyze-traffic.py`)
7. Close browser, mark phase complete via `phase-state.py`

### Phase 2: Methodology

| Attribute     | Detail                                                                 |
|---------------|------------------------------------------------------------------------|
| Skill         | `methodology` (v0.2.0)                                                |
| What it does  | Analyze captured traffic, identify protocol type, design CLI command structure, implement the full Python package |
| Input         | `raw-traffic.json`, `traffic-analysis.json`, auth state               |
| Output        | Complete CLI package under `<app>/agent-harness/cli_web/<app>/`       |
| Hard gate     | `raw-traffic.json` must exist with write operations (or documented read-only exception) |

**Key substeps:**
1. Step A -- Analyze: read `traffic-analysis.json`, parse raw traffic, group endpoints, detect protocol (REST / GraphQL / batchexecute / HTML scraping / custom RPC), detect auth pattern, write `<APP>.md` API map
2. Step B -- Implement: study a reference CLI of the same protocol, scaffold via boilerplate skill, implement core modules sequentially (`exceptions.py` then `client.py` then `auth.py` then `models.py`), implement command modules in parallel via subagents, wire everything together in `<app>_cli.py`
3. Smoke check: install with `pip install -e .`, verify `--help`, `auth status`, one read, one write

### Phase 3: Testing

| Attribute     | Detail                                                                 |
|---------------|------------------------------------------------------------------------|
| Skill         | `testing` (v0.2.0)                                                    |
| What it does  | Write unit tests (mocked HTTP), live E2E tests, subprocess tests; document everything in TEST.md |
| Input         | Complete implementation from Phase 2, `<APP>.md`                      |
| Output        | `tests/test_core.py`, `tests/test_e2e.py`, `tests/TEST.md`           |
| Hard gate     | All core modules and commands must exist, `pip install -e .` must succeed |

**Three test layers:**
1. Unit (`test_core.py`): mocked HTTP, no network, tests core functions and exception hierarchy
2. E2E live (`test_e2e.py`): real API calls, requires auth (fails, never skips, on missing auth)
3. Subprocess (`test_e2e.py`): runs the installed `cli-web-<app>` binary via `_resolve_cli()`

**Optional fourth layer:** VCR.py integration tests for complex protocols (batchexecute, GraphQL).

### Phase 4: Standards

| Attribute     | Detail                                                                 |
|---------------|------------------------------------------------------------------------|
| Skill         | `standards` (v0.3.0)                                                  |
| What it does  | Implementation review (3 parallel agents), 75-check structural audit, packaging, end-user smoke test, skill generation |
| Input         | Passing test suite, TEST.md, all source code                          |
| Output        | Validated CLI, `setup.py`, Claude skill at `.claude/skills/<app>-cli/SKILL.md`, updated README/CHANGELOG/registry |
| Hard gate     | 100% test pass rate from Phase 3, TEST.md has both Part 1 and Part 2  |

**Key substeps:**
1. Implementation review: 3 parallel agents (traffic-fidelity, harness-compliance, output-UX) score findings 0-100; critical issues (90-100 confidence) must be fixed before proceeding
2. 75-check quality checklist across 11 categories (directory structure, required files, CLI implementation, core modules, test standards, documentation, packaging, code quality, REPL, error handling, UX)
3. Create `setup.py`, install, verify `which cli-web-<app>`
4. End-user smoke test: auth login, auth status, one read, one write
5. Post-smoke: generate Claude skill (two copies), update README, CHANGELOG, registry.json, CI matrix

### Pipeline Support Skills

Two additional skills support the pipeline but are not phases themselves:

| Skill           | Purpose                                                      | Invoked by         |
|-----------------|--------------------------------------------------------------|--------------------|
| `boilerplate`   | Scaffolds core/ and utils/ modules with protocol-appropriate templates | methodology (Phase 2, Step B.0) |
| `gap-analyzer`  | Compares implemented commands against `<APP>.md` to find missing endpoints | `/refine` command  |

---

## 3. Data Flow Diagram

The following diagram traces data from the user's browser through the pipeline to a finished CLI.

```
  User's Browser (via playwright-cli)
        |
        |  tracing-start / browse / tracing-stop
        v
  .playwright-cli/traces/              Trace zip files (.network + resources/)
        |
        |  parse-trace.py --latest
        v
  <app>/traffic-capture/
    raw-traffic.json                   Filtered JSON array of HTTP request/response entries
        |
        |  analyze-traffic.py (auto-invoked by parse-trace.py)
        v
  <app>/traffic-capture/
    traffic-analysis.json              Protocol type, auth pattern, endpoint groups,
        |                              GraphQL ops, batchexecute RPC IDs, suggested commands
        |
        |  methodology skill reads both files
        v
  +---------------------------------------------+
  | Phase 2: Methodology                        |
  |                                             |
  |  traffic-analysis.json ---> <APP>.md        |   API map, data model, auth scheme
  |  raw-traffic.json --------> <APP>.md        |
  |                                             |
  |  <APP>.md ------> boilerplate skill         |   Scaffold core/ modules
  |                      |                      |
  |                      v                      |
  |              core/exceptions.py             |
  |              core/client.py                 |
  |              core/auth.py                   |
  |              utils/helpers.py               |
  |              utils/output.py                |
  |                      |                      |
  |  reference CLI ----> command implementation |   Parallel subagents per command group
  |                      |                      |
  |                      v                      |
  |              commands/<resource>.py          |
  |              <app>_cli.py                   |
  |              setup.py                       |
  +---------------------------------------------+
        |
        v
  <app>/agent-harness/                 Complete CLI package
    cli_web/<app>/                     ready for pip install -e .
        |
        |  testing skill
        v
  tests/test_core.py                   Unit + E2E + subprocess tests
  tests/test_e2e.py
  tests/TEST.md
        |
        |  standards skill
        v
  Validated, published CLI             Installed as cli-web-<app>
  .claude/skills/<app>-cli/SKILL.md    Claude skill for future use
```

**Alternative capture path (mitmproxy):**

```
  User's Browser (proxied through mitmproxy)
        |
        |  mitmproxy-capture.py start-proxy / stop-proxy
        v
  <app>/traffic-capture/
    raw-traffic.json                   Same schema as parse-trace.py output,
        |                              plus enhanced fields: request_sequence,
        |                              session_lifecycle, endpoint_sizes
        v
  (continues into methodology as above)
```

---

## 4. Generated CLI Anatomy

Every generated CLI follows a fixed package layout. The structure is enforced by the boilerplate skill and validated by the standards skill's 75-check audit.

### Package Tree

```
<app>/
  agent-harness/
    <APP>.md                           Software-specific SOP (API map, data model, auth)
    README.md                          Package documentation
    setup.py                           PyPI config, find_namespace_packages, console_scripts
    cli_web/                           Namespace package (NO __init__.py)
      <app>/                           Sub-package (HAS __init__.py)
        __init__.py                    Version declaration
        __main__.py                    python -m cli_web.<app> support
        <app>_cli.py                   Main Click entry point, REPL default mode
        core/
          __init__.py
          exceptions.py                Typed exception hierarchy (AppError base)
          client.py                    HTTP client (httpx or curl_cffi)
          auth.py                      Auth management (omitted for no-auth sites)
          session.py                   State + undo/redo
          models.py                    Response data models
          rpc/                         Optional: for non-REST protocols (batchexecute)
            __init__.py
            types.py                   RPC method enum, URL constants
            encoder.py                 Request encoding (f.req body builder)
            decoder.py                 Response decoding (prefix strip, chunk parse)
        commands/
          __init__.py
          <resource>.py                One file per API resource group
        utils/
          __init__.py
          repl_skin.py                 Unified REPL skin (copied from plugin)
          helpers.py                   handle_errors(), resolve_partial_id(), print_json()
          output.py                    json_success(), json_error()
          config.py                    APP_NAME, CONFIG_DIR, get_auth_path()
        tests/
          __init__.py
          TEST.md                      Test plan (Part 1) + results (Part 2)
          test_core.py                 Unit tests with mocked HTTP
          test_e2e.py                  Live E2E + subprocess tests
```

### Key Architectural Decisions

**Namespace packages.** `cli_web/` is a PEP 420 namespace package (no `__init__.py`). Each generated CLI is a sub-package under it. This allows multiple CLIs to coexist in the same Python environment without conflicting `__init__.py` files.

**Exception hierarchy.** Every CLI defines a typed exception tree rooted at `<App>Error`. Required subtypes: `AuthError` (with `recoverable` flag), `RateLimitError` (with `retry_after`), `NetworkError`, `ServerError` (with `status_code`), `NotFoundError`, `RPCError`. These map to structured JSON error codes (AUTH_EXPIRED, RATE_LIMITED, etc.) for agent consumption.

**Dual interaction mode.** Every CLI supports both subcommand mode (`cli-web-<app> stories list --json`) and REPL mode (bare `cli-web-<app>` launches the REPL). REPL is the default via Click's `invoke_without_command=True`.

**--json on every command.** Not just on the group, but on each individual subcommand. Errors in `--json` mode are also JSON, not plain text. This makes every CLI fully machine-readable.

**HTTP client selection.** Default is `httpx`. Sites with Cloudflare or anti-bot protection use `curl_cffi` with Chrome TLS impersonation. Sites with Cloudflare managed challenges use `camoufox` (stealth headless Firefox) for browser-interactive operations combined with `curl_cffi` for read-only endpoints.

**Auth storage.** Credentials at `~/.config/cli-web-<app>/auth.json` with `chmod 600`. Environment variable `CLI_WEB_<APP>_AUTH_JSON` for CI/CD. Auth login uses Python `sync_playwright()` (not npx) to avoid interactive input race conditions.

---

## 5. Scripts Overview

All scripts live in `cli-anything-web-plugin/scripts/`.

| Script                    | Language   | Purpose                                                                                          | When Used                                    |
|---------------------------|------------|--------------------------------------------------------------------------------------------------|----------------------------------------------|
| `parse-trace.py`          | Python     | Converts playwright-cli trace zip files (.network + resources/) into `raw-traffic.json`. Filters out static assets. Auto-invokes `analyze-traffic.py`. | Phase 1, after `tracing-stop`                |
| `analyze-traffic.py`      | Python     | Analyzes `raw-traffic.json` to detect protocol type (REST, GraphQL, batchexecute, SSR), auth pattern, endpoint grouping, pagination, protection signals, and suggested CLI commands. v1.3.0 adds request sequencing, session lifecycle, and endpoint size analysis for mitmproxy captures. | Auto-invoked by `parse-trace.py`; can also run standalone |
| `mitmproxy-capture.py`    | Python     | Alternative to trace-based capture. Runs a mitmproxy proxy that intercepts traffic with full response bodies, real-time noise filtering, deduplication, and enhanced metadata. Supports `start-proxy`/`stop-proxy` for agent-driven browsing. | Phase 1, when `--mitmproxy` flag is passed   |
| `site-fingerprint.js`     | JavaScript | All-in-one site assessment script run inside playwright-cli's `run-code`. Detects framework (Next.js, Nuxt, Angular, React, Google batchexecute), protection (Cloudflare, AWS WAF, CAPTCHA, Akamai, DataDome, PerimeterX), iframes, auth state, service workers. | Phase 1, Step 2                              |
| `phase-state.py`          | Python     | Pipeline phase state manager. Tracks completion status of all 4 phases. Prevents re-running expensive phases when later phases fail. Supports `status`, `complete`, `fail`, `reset`, `check` subcommands. | Before and after each phase                  |
| `capture-checkpoint.py`   | Python     | Save/restore capture session state within Phase 1. Tracks step progress, trace IDs, auth status, assessment findings. Enables resuming interrupted capture sessions. | Phase 1, start and end                       |
| `repl_skin.py`            | Python     | Unified REPL terminal interface for all cli-web-* CLIs. Provides branded banners, colored prompts, status/success/error/warning/info output methods, table formatting. Copied into each generated CLI's `utils/` directory. | Phase 2, copied into generated CLI           |
| `setup.sh`                | Bash       | Plugin setup script. Verifies prerequisites (Node.js, npx, Python), checks for Windows bash environment compatibility. | Initial plugin installation                  |
| `extract-browser-cookies.py` | Python  | Cookie extraction utility for auth implementation.                                               | Phase 2, during auth module implementation   |
| `launch-chrome-debug.sh`  | Bash       | Launches Chrome with remote debugging for the chrome-devtools MCP fallback path.                 | Only when playwright-cli is unavailable      |

---

## 6. Generated CLI Inventory

The repository contains 14 generated CLIs spanning 7 distinct protocol types. Each CLI lives in its own directory with the standard `agent-harness/cli_web/<app>/` structure.

| CLI Name             | Directory    | Protocol                        | HTTP Client   | Auth Type    | Key Pattern                                         |
|----------------------|--------------|---------------------------------|---------------|--------------|-----------------------------------------------------|
| `cli-web-stitch`     | `stitch/`    | batchexecute RPC                | httpx         | Google SSO   | Google SSO + RPC codec (Nemo service)               |
| `cli-web-reddit`     | `reddit/`    | REST JSON API                   | curl_cffi     | None/Public  | Public .json API, bot detection bypass              |
| `cli-web-booking`    | `booking/`   | GraphQL + HTML hybrid           | curl_cffi     | None (WAF)   | AWS WAF bypass, dual protocol                       |
| `cli-web-gai`        | `gai/`       | Browser-rendered (Playwright)   | Playwright    | None         | Headless rendering, AI search                       |
| `cli-web-notebooklm` | `notebooklm/` | batchexecute RPC              | httpx         | Google SSO   | Google SSO + RPC codec                              |
| `cli-web-pexels`     | `pexels/`    | SSR + __NEXT_DATA__             | curl_cffi     | None         | Cloudflare bypass, photo/video download             |
| `cli-web-unsplash`   | `unsplash/`  | REST API                        | curl_cffi     | None         | Public JSON API, anti-bot bypass                    |
| `cli-web-producthunt` | `producthunt/` | HTML scraping                | curl_cffi     | None         | Cloudflare bypass                                   |
| `cli-web-futbin`     | `futbin/`    | HTML + JSON API                 | httpx         | None         | HTML scraping, market analysis, trading signals     |
| `cli-web-gh-trending` | `gh-trending/` | HTML scraping               | httpx         | None         | Simple SSR, no auth                                 |
| `cli-web-youtube`    | `youtube/`   | InnerTube REST API              | httpx         | None         | Internal POST API, search/video/channel             |
| `cli-web-hackernews` | `hackernews/` | REST API                      | httpx         | Cookie       | Firebase + Algolia API, stories/search/users        |
| `cli-web-codewiki`   | `codewiki/`  | batchexecute RPC                | httpx         | None         | Gemini-powered wiki/chat, repos/wiki/chat           |
| `cli-web-chatgpt`    | `chatgpt/`   | REST API + Camoufox browser     | Camoufox/REST | OpenAI SSO   | Chat, image generation, Cloudflare managed challenge bypass |

### Protocol Distribution

| Protocol Type            | Count | CLIs                                              |
|--------------------------|-------|----------------------------------------------------|
| REST API                 | 4     | reddit, unsplash, youtube, hackernews              |
| batchexecute RPC         | 3     | stitch, notebooklm, codewiki                       |
| HTML scraping            | 3     | producthunt, futbin, gh-trending                   |
| SSR + framework data     | 1     | pexels (__NEXT_DATA__)                             |
| GraphQL + HTML hybrid    | 1     | booking                                            |
| Browser-rendered         | 1     | gai (Playwright headless)                          |
| REST + Camoufox hybrid   | 1     | chatgpt                                            |

### Auth Distribution

| Auth Type     | Count | CLIs                                                        |
|---------------|-------|-------------------------------------------------------------|
| None (public) | 10    | reddit, booking, gai, pexels, unsplash, producthunt, futbin, gh-trending, youtube, codewiki |
| Google SSO    | 2     | stitch, notebooklm                                          |
| Cookie-based  | 1     | hackernews                                                   |
| OpenAI SSO    | 1     | chatgpt                                                      |

---

## 7. Site Profiles

The pipeline adapts its behavior based on the target site's profile, identified during Phase 1 fingerprinting.

| Profile             | Auth? | Operations          | Pipeline Adaptations                                      |
|---------------------|-------|---------------------|------------------------------------------------------------|
| Auth + CRUD         | Yes   | Create, Read, Update, Delete | Full pipeline, all modules, all test layers        |
| Auth + Generation   | Yes   | Generate, Poll, Download | Polling/backoff helpers, `--wait`/`--retry` options       |
| Auth + Read-only    | Yes   | Read, Search, Export | Skip write tests, read-only commands only                 |
| No-auth + CRUD      | No    | Full CRUD           | Omit auth.py, session.py, auth commands                   |
| No-auth + Read-only | No    | Read, Search        | Minimal capture, omit auth, read-only commands only        |

---

## 8. Tool Hierarchy

The plugin enforces a strict tool priority for browser automation.

### During Development (Phases 1-4)

| Priority | Tool                              | Purpose                        |
|----------|-----------------------------------|--------------------------------|
| 1        | `npx @playwright/cli@latest`      | Traffic recording via tracing  |
| 1b       | `mitmproxy-capture.py`            | Optional proxy-based capture   |
| 2        | `mcp__chrome-devtools__*`         | Fallback if playwright unavailable |
| NEVER    | `mcp__claude-in-chrome__*`        | Blocked (cannot capture request bodies) |

### In Generated CLIs (End-User)

| Tool                          | Purpose                              |
|-------------------------------|--------------------------------------|
| Python `sync_playwright()`    | `auth login` command only            |
| `httpx`                       | Runtime HTTP for unprotected sites   |
| `curl_cffi`                   | Runtime HTTP for anti-bot sites      |
| `camoufox`                    | Cloudflare managed challenge bypass  |

---

## 9. Naming Conventions

| Convention        | Pattern                           | Example                     |
|-------------------|-----------------------------------|-----------------------------|
| CLI command       | `cli-web-<app>`                   | `cli-web-hackernews`        |
| Python namespace  | `cli_web.<app>`                   | `cli_web.hackernews`        |
| Config directory  | `~/.config/cli-web-<app>/`        | `~/.config/cli-web-hackernews/` |
| API map document  | `<APP>.md`                        | `HACKERNEWS.md`             |
| Plugin command    | `/cli-anything-web`               | --                          |
| Traffic directory | `<app>/traffic-capture/`          | `hackernews/traffic-capture/` |
| App names         | No hyphens, underscores OK        | `monday_com`, `gh_trending` |

---

## 10. Tech Stack Summary (Generated CLIs)

| Concern          | Technology                                                         |
|------------------|--------------------------------------------------------------------|
| CLI framework    | Click (`@click.group(invoke_without_command=True)`)                |
| HTTP client      | httpx (default) or curl_cffi (anti-bot) or camoufox (managed challenges) |
| HTML parsing     | BeautifulSoup4                                                     |
| Terminal output  | Rich (>=13.0) for tables, spinners, colored status                 |
| Auth browser     | Python sync_playwright() with launch_persistent_context()          |
| Packaging        | setuptools with find_namespace_packages(include=["cli_web.*"])     |
| Testing          | pytest, unittest.mock, optional VCR.py                             |
