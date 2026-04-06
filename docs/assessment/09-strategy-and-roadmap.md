# 09 -- Strategy Trade-offs & Migration Roadmap

**Assessment Unit**: 10 of 10
**Date**: 2026-04-06
**Scope**: Decide between dual-output (Python OR TypeScript) and full-replacement (all future CLIs are TypeScript). Produce a phased migration roadmap with effort estimates.

---

## 1. Current State Summary

### Plugin Assets (what must be migrated or duplicated)

| Asset Category | Files | Lines | Description |
|---|---|---|---|
| Skill Markdown (4 skills + boilerplate + gap-analyzer) | 6 | 2,568 | capture, methodology, testing, standards, boilerplate, gap-analyzer |
| Reference examples (Python) | 6 `.py` files | 893 | exception hierarchy, client architecture, polling/backoff, rich output, persistent context, helpers module |
| Reference docs (Markdown) | 11 `.md` files | ~2,000 | auth strategies, batchexecute protocol, SSR patterns, traffic patterns, quality checklist, test patterns, etc. |
| Python scripts (plugin tooling) | 7 `.py` files | 3,589 | parse-trace, analyze-traffic, mitmproxy-capture, repl_skin, phase-state, capture-checkpoint, extract-browser-cookies |
| Agent definitions | 3 `.md` files | ~300 | traffic-fidelity-reviewer, harness-compliance-reviewer, output-ux-reviewer |
| Templates | 2 `.md` templates | ~200 | SKILL.md.template, README.md.template |
| **Total plugin assets** | **~35 files** | **~9,550** | |

### Generated CLIs (14 total)

| CLI | Lines | Protocol | HTTP Client | Anti-bot | Auth |
|---|---|---|---|---|---|
| futbin | 4,445 | HTML + JSON | httpx + BS4 | None | None |
| notebooklm | 5,037 | batchexecute | httpx | None | Google SSO |
| stitch | 4,218 | batchexecute | httpx | None | Google SSO |
| reddit | 3,544 | REST | curl_cffi | Bot detection | None |
| hackernews | 2,818 | REST | httpx | None | Cookie |
| codewiki | 2,589 | batchexecute | httpx | None | None |
| booking | 2,385 | GraphQL + HTML | curl_cffi + BS4 | AWS WAF | None |
| chatgpt | 2,224 | REST + Browser | curl_cffi + camoufox | Cloudflare managed | OpenAI SSO |
| pexels | 2,210 | SSR + __NEXT_DATA__ | curl_cffi | Cloudflare | None |
| unsplash | 2,157 | REST | curl_cffi | Bot detection | None |
| producthunt | 1,810 | HTML scraping | curl_cffi + BS4 | Cloudflare | None |
| youtube | 1,687 | InnerTube REST | httpx | None | None |
| gh-trending | 1,661 | HTML scraping | httpx + BS4 | None | None |
| gai | 1,610 | Browser-rendered | httpx + Playwright | None | None |
| **Total** | **38,395** | | | | |

### Dependency Distribution

| Dependency | CLIs Using It | Count | Migration Difficulty |
|---|---|---|---|
| httpx | hackernews, youtube, gh-trending, futbin, gai, codewiki, notebooklm, stitch | 8 | Low -- direct TS equivalents exist (got, axios, ky, undici) |
| curl_cffi (TLS impersonation) | reddit, unsplash, pexels, producthunt, booking, chatgpt | 6 | **HIGH** -- no production-grade TS equivalent |
| BeautifulSoup4 (HTML parsing) | futbin, gh-trending, producthunt, booking | 4 | Low -- cheerio is a direct TS equivalent |
| batchexecute RPC codec | notebooklm, stitch, codewiki | 3 | Medium -- TS can do string manipulation, but codecs are hand-tuned |
| sync_playwright (auth login) | notebooklm, stitch, chatgpt | 3 | **Advantage** -- Playwright is TS-native |
| camoufox (stealth browser) | chatgpt | 1 | Medium -- puppeteer-extra-plugin-stealth exists |
| Click (CLI framework) | all 14 | 14 | Low -- Commander.js, oclif, yargs are mature |
| Rich (terminal output) | all 14 | 14 | Medium -- ink (React for CLI), chalk + cli-table3, or oclif UX |

---

## 2. Strategy Comparison Matrix

| Factor | Dual Output (Python OR TypeScript) | Full Replacement (TypeScript only) |
|---|---|---|
| **Maintenance burden** | 2x templates, 2x reference examples, 2x test patterns. Every skill change requires updating both language paths. | 1x everything after migration completes. Single set of templates, references, test patterns. |
| **Existing CLI impact** | None. All 14 Python CLIs continue working unchanged. | Must eventually port 14 CLIs (38,395 lines). Likely keep Python CLIs in maintenance mode during transition. |
| **New CLI flexibility** | User picks language per CLI at generation time. Useful if curl_cffi-dependent sites remain Python-only. | All new CLIs are TS. Simpler mental model but no escape hatch for curl_cffi-dependent sites. |
| **Skill complexity** | Conditional branching (`if python` / `if typescript`) in methodology, testing, standards skills. Boilerplate skill needs full duplication. | Clean single-path skills. No conditionals. Easier to maintain and evolve. |
| **Time to first TS CLI** | Shorter: add TS boilerplate + adapt one skill path. Python path unchanged. Can ship a TS CLI in ~2-3 weeks. | Longer: must build complete TS pipeline (boilerplate + methodology + testing + standards) before shipping anything. ~5-7 weeks minimum. |
| **Long-term technical debt** | Growing. Two parallel template systems drift over time. Bug fixes must be applied twice. Conditional logic in skills becomes fragile. | None after migration. Single codebase, single set of conventions. |
| **Risk profile** | Low. Python fallback always exists. TS gaps (curl_cffi) don't block anything -- fall back to Python for those sites. | Higher. If curl_cffi gap can't be solved, 6/14 CLIs can't migrate. TS pipeline must be complete before it's useful. |
| **Developer experience** | Cognitive overhead: must remember which language each CLI uses. Two different test runners, two package managers. | Uniform: all CLIs are `npm install`, all tests are vitest/jest, all packaging is the same. |
| **Agent integration** | Agents must handle both `pip install` and `npm install` patterns. Skill definitions need language awareness. | Single `npm install -g cli-web-<app>` pattern. Simpler for downstream agent consumption. |
| **Ecosystem alignment** | Python CLI ecosystem is mature (Click, Rich, httpx). TS ecosystem is growing but less CLI-focused. | TS/Node ecosystem is where Playwright, Puppeteer, and browser automation tooling live natively. |

---

## 3. Critical Risk Assessment

### RISK-1: curl_cffi TLS Impersonation Gap -- HIGH

**Affected CLIs**: reddit, unsplash, pexels, producthunt, booking, chatgpt (6/14 = 43%)

**The problem**: curl_cffi impersonates Chrome's TLS fingerprint at the libcurl level, bypassing bot detection that blocks standard HTTP clients. There is no equivalent Node.js/TypeScript library that provides production-grade TLS fingerprint impersonation.

**Candidate TS alternatives**:
- `got-scraping` (Apify): Uses header/TLS fingerprint rotation. Less reliable than curl_cffi for Cloudflare sites. Does not impersonate at the libcurl level.
- `playwright` (headless browser): Works but is 10-100x slower than HTTP requests. Not viable for CLI commands that need sub-second response times.
- `puppeteer-extra-plugin-stealth`: Browser-based, same performance problem as Playwright.
- Native `curl` child process with `--impersonate` flag: Requires curl 8.6+ with impersonation support. Not widely deployed. No clean async TS API.
- `node-curl-impersonate` (community): Wraps libcurl-impersonate. Alpha quality, limited maintenance, no TypeScript types.

**Risk rating**: HIGH. No drop-in TS replacement exists. Mitigation options are slower, less reliable, or immature. This is the single largest blocker for full replacement.

**Mitigation strategies**:
1. Keep Python for curl_cffi-dependent CLIs (hybrid approach)
2. Invest in a Node.js binding for libcurl-impersonate (build or sponsor)
3. Accept that some sites may require browser-mode fallback (Playwright) with performance penalty
4. Monitor `got-scraping` and `node-curl-impersonate` maturity

### RISK-2: batchexecute RPC Codec Complexity -- MEDIUM

**Affected CLIs**: notebooklm, stitch, codewiki (3/14 = 21%)

**The problem**: The batchexecute codec involves complex nested JSON serialization, security prefix stripping, and multi-layer response parsing. The existing Python codecs (encoder.py + decoder.py) are hand-tuned per app.

**Why MEDIUM, not HIGH**: The codec is pure string/JSON manipulation. TypeScript handles JSON natively and has strong string processing. The codec logic can be ported 1:1. The risk is in subtle encoding differences (character escaping, Unicode handling) that may cause silent data corruption.

**Mitigation**: Port one codec (codewiki -- simplest, no auth) first and validate against live traffic captures.

### RISK-3: Stealth Browser (camoufox) -- MEDIUM

**Affected CLIs**: chatgpt (1/14 = 7%)

**The problem**: camoufox is a stealth Firefox build that bypasses Cloudflare managed challenges. The TS equivalent ecosystem includes `puppeteer-extra-plugin-stealth` (Chrome-based) and `rebrowser-playwright`, but Cloudflare detection evolves continuously.

**Why MEDIUM**: Only one CLI uses it. `puppeteer-extra-plugin-stealth` is actively maintained and covers most detection vectors. The chatgpt CLI also uses curl_cffi for non-browser operations, compounding with RISK-1.

**Mitigation**: Use `puppeteer-extra-plugin-stealth` for browser operations. Accept that this is an arms race -- both Python and TS solutions require ongoing maintenance.

### RISK-4: REPL Parity -- MEDIUM

**Affected CLIs**: all 14 (100%)

**The problem**: Click's `invoke_without_command=True` combined with `standalone_mode=False` provides clean REPL dispatch. The current REPL skin (437 lines of Python) uses Click's internals for argument parsing and command routing. No TS CLI framework has an exact equivalent.

**Candidate TS approaches**:
- Commander.js: Has `addCommand()` but no REPL dispatch mode. Would need a custom REPL loop.
- oclif: Enterprise-grade but opinionated. Built-in REPL is not a standard feature.
- yargs: Has `.parseAsync()` which can be called in a loop. Closest to Click's `standalone_mode=False`.
- Custom REPL: Use Node.js `readline` with yargs/commander for parsing. Most flexible, most work.

**Why MEDIUM**: A custom REPL is feasible (readline + command parsing is well-understood in Node.js). The work is ~200-300 lines of TS. The risk is in edge cases: quoted arguments, tab completion, history, and signal handling.

**Mitigation**: Build the TS REPL skin once as a shared package. Port the 437-line Python repl_skin.py as a reference.

### RISK-5: Plugin Script Migration -- LOW

**Affected**: All plugin pipeline tooling (3,589 lines across 7 scripts)

**The problem**: The plugin's own scripts (parse-trace.py, analyze-traffic.py, mitmproxy-capture.py, etc.) are Python. These are developer-side tools, not end-user CLI code. They run during the capture and analysis phases.

**Why LOW**: These scripts are independent of the generated CLI language. They can remain Python even if generated CLIs switch to TypeScript. The capture phase uses playwright-cli (which is already a Node.js tool). The analysis scripts process JSON -- language doesn't matter.

**Mitigation**: Keep plugin scripts in Python. Only port if there's a compelling reason (there isn't).

---

## 4. Phased Migration Roadmap

The recommended approach uses a **dual-output bridge strategy**: start with dual-output to prove TS viability on simple CLIs, then evaluate full replacement based on results.

### Phase 1: Foundation (Weeks 1-2)

**Goal**: Create TS boilerplate templates and shared infrastructure.

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| TS exception hierarchy template | ~80 | 0.5d | None |
| TS client architecture template (httpx variant only) | ~120 | 1d | Exception hierarchy |
| TS helpers module template (handle_errors, print_json) | ~100 | 0.5d | Exception hierarchy |
| TS config module template | ~40 | 0.25d | None |
| TS output module template | ~50 | 0.25d | None |
| TS REPL skin (shared package) | ~300 | 2d | Commander.js or yargs evaluation |
| TS boilerplate skill (SKILL.md adaptation) | ~800 | 2d | All templates above |
| package.json / tsconfig.json template | ~60 | 0.25d | None |
| **Total** | **~1,550** | **6-7 days** | |

**Success criteria**:
- `npm create cli-web-<app>` scaffolds a complete TS CLI skeleton
- Skeleton compiles with `tsc --noEmit`
- REPL skin handles quoted arguments, `--json` propagation, and `help` command
- Exception hierarchy maps HTTP status codes to typed errors identical to Python version

**Key decision**: Commander.js vs yargs vs oclif. Recommended: **Commander.js** -- closest to Click's decorator model, lightest weight, most popular.

### Phase 2: Proof of Concept (Weeks 3-4)

**Goal**: Port 2 simple CLIs to TypeScript to validate the template system end-to-end.

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| Port `gh-trending` to TS | ~500 | 2d | Phase 1 templates |
| Port `hackernews` to TS (REST + cookie auth) | ~800 | 3d | Phase 1 templates |
| TS methodology skill variant | ~450 | 3d | Proof-of-concept results |
| TS testing skill variant | ~400 | 2d | Methodology skill |
| Side-by-side comparison report | ~100 | 0.5d | Both ports complete |
| **Total** | **~2,250** | **10-11 days** | |

**Why these CLIs**:
- `gh-trending` (1,661 lines Python): Simplest CLI. HTML scraping with httpx + BS4. No auth. Maps cleanly to TS with cheerio. Validates basic template system.
- `hackernews` (2,818 lines Python): REST API with httpx. Cookie auth. Has search, CRUD-like operations (submit, comment, upvote). Validates auth flow and command complexity.

**Success criteria**:
- Both TS CLIs pass equivalent test suites (unit + E2E + subprocess)
- `--json` output is byte-identical to Python version for the same input
- REPL works with all commands from the Python version
- `npm install -g` produces a working `cli-web-gh-trending` binary
- Performance is comparable (response time within 2x of Python version)

**Critical validation**: If the TS ports reveal systemic issues (e.g., cheerio cannot parse the same HTML as BS4, or the REPL has edge cases), document blockers before proceeding.

### Phase 3: Hard Problems (Weeks 5-8)

**Goal**: Solve the curl_cffi gap and validate against anti-bot-protected sites.

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| curl_cffi alternative research and benchmarking | -- | 3d | None |
| TS anti-bot client module (got-scraping or custom) | ~200 | 3d | Research results |
| Port `reddit` to TS (curl_cffi-dependent) | ~1,000 | 3d | Anti-bot client |
| Port `pexels` to TS (Cloudflare + __NEXT_DATA__) | ~700 | 2d | Anti-bot client |
| TS batchexecute codec (shared package) | ~300 | 2d | None |
| Port `codewiki` to TS (batchexecute, no auth) | ~800 | 2d | Batchexecute codec |
| **Total** | **~3,000** | **15-18 days** | |

**Success criteria**:
- reddit TS CLI can fetch subreddit feeds without 403 errors
- pexels TS CLI bypasses Cloudflare and extracts __NEXT_DATA__
- codewiki TS CLI can execute batchexecute RPC calls and decode responses
- Anti-bot success rate is within 5% of curl_cffi Python baseline

**Decision gate**: At the end of Phase 3, evaluate results:
- If curl_cffi gap is solved: proceed to Phase 4 (full coverage)
- If curl_cffi gap is NOT solved: lock in dual-output strategy, keep curl_cffi-dependent CLIs in Python

### Phase 4: Full Coverage (Weeks 9-14)

**Goal**: Port remaining CLIs or declare the TS pipeline ready for all new CLIs.

This phase has two paths depending on the Phase 3 decision gate:

**Path A (curl_cffi solved -- full replacement)**:

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| Port `youtube` to TS | ~500 | 1.5d | Phase 1 templates |
| Port `futbin` to TS | ~1,200 | 3d | Anti-bot client (Phase 3) |
| Port `booking` to TS (GraphQL + AWS WAF) | ~700 | 2.5d | Anti-bot client |
| Port `unsplash` to TS | ~600 | 1.5d | Anti-bot client |
| Port `producthunt` to TS | ~500 | 1.5d | Anti-bot client |
| Port `gai` to TS (Playwright rendering) | ~500 | 2d | Playwright TS |
| Port `notebooklm` to TS (batchexecute + Google SSO) | ~1,500 | 4d | Batchexecute codec + auth |
| Port `stitch` to TS (batchexecute + Google SSO) | ~1,200 | 3d | Batchexecute codec + auth |
| Port `chatgpt` to TS (camoufox + curl_cffi) | ~700 | 3d | Stealth browser + anti-bot |
| **Total** | **~7,400** | **22-26 days** | |

**Path B (curl_cffi NOT solved -- dual output)**:

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| Port `youtube` to TS | ~500 | 1.5d | Phase 1 templates |
| Port `gai` to TS | ~500 | 2d | Playwright TS |
| Add language selector to `/cli-anything-web` command | ~100 | 1d | Both paths working |
| Document Python-only requirements (curl_cffi sites) | ~50 | 0.5d | None |
| **Total** | **~1,150** | **5 days** | |

### Phase 5: Skill Migration (Weeks 13-16 or Weeks 9-10 for Path B)

**Goal**: Update all plugin skills to support TS output.

| Deliverable | Lines (est.) | Effort | Dependencies |
|---|---|---|---|
| TS boilerplate templates (full) | ~800 | Already done in Phase 1 | -- |
| TS reference examples (6 files) | ~900 | 2-3d | Boilerplate |
| Methodology skill (TS variant or TS-only rewrite) | ~450 | 3-5d | Boilerplate + references |
| Testing skill (TS variant -- vitest/jest patterns) | ~400 | 2-3d | Methodology |
| Standards skill (TS variant -- npm publish, quality checks) | ~350 | 1-2d | Testing |
| HARNESS.md update (TS conventions, naming, packaging) | ~300 | 1d | All skills |
| Quality checklist update (75 checks adapted for TS) | ~200 | 1d | Standards skill |
| Agent definitions update (3 reviewer agents) | ~100 | 0.5d | Standards skill |
| **Total** | **~3,500** | **11-16 days** | |

**Success criteria**:
- `/cli-anything-web` command generates a complete TS CLI from a URL
- Generated TS CLI passes 75-check quality checklist
- All 3 reviewer agents work with TS code
- `verify-plugin.sh` validates TS CLIs

---

## 5. Effort Summary

### Total Effort by Strategy

| Strategy | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Phase 5 | **Total** |
|---|---|---|---|---|---|---|
| **Dual Output** | 7d | 11d | 18d* | 5d | 16d | **57 days** |
| **Full Replacement** | 7d | 11d | 18d | 26d | 11d | **73 days** |

*Phase 3 is required for both strategies to evaluate the curl_cffi gap. Dual Output can proceed with a partial Phase 3 if the gap proves unsolvable.

### Effort Breakdown by Component

| Component | Lines to Write/Change | Effort (days) | Dependencies | Risk |
|---|---|---|---|---|
| TS boilerplate templates | ~1,550 | 6-7 | None | Low |
| TS reference examples (6 files) | ~900 | 2-3 | Boilerplate | Low |
| TS REPL skin (shared package) | ~300 | 2 | CLI framework decision | Medium |
| Methodology skill (TS variant) | ~450 | 3-5 | Boilerplate + references | Low |
| Testing skill (TS variant) | ~400 | 2-3 | Methodology | Low |
| Standards skill (TS variant) | ~350 | 1-2 | Testing | Low |
| HARNESS.md update | ~300 | 1 | All skills | Low |
| Proof-of-concept CLI ports (2) | ~1,300 | 5 | Boilerplate | Low |
| curl_cffi solution research + implementation | ~200 | 3-5 | Research | **High** |
| Anti-bot-dependent CLI ports (3) | ~1,700 | 7 | curl_cffi solution | **High** |
| batchexecute codec (TS) | ~300 | 2 | None | Medium |
| Remaining CLI ports (8) | ~7,400 | 22-26 | All above | Medium |
| Quality checklist + reviewer agent updates | ~300 | 1.5 | Standards skill | Low |

---

## 6. Decision Framework

### Choose Dual Output IF:

- You want **incremental adoption** -- ship a TS CLI next week, not next month
- The existing 14 Python CLIs are **actively used** and you don't want to risk regressions during porting
- You are **not sure TS is the right long-term call** and want to validate before committing
- You expect to keep generating CLIs for **curl_cffi-dependent sites** (Cloudflare, bot-protected) where no TS solution exists today
- You prefer **lower upfront risk** and can tolerate the maintenance overhead of two parallel template systems
- Your team has **mixed Python/TS expertise** and wants to use the stronger language per situation

### Choose Full Replacement IF:

- You want **long-term simplicity** -- one language, one package manager, one test runner, one set of conventions
- You are willing to invest **73 days of effort** upfront to eliminate all Python dependencies
- You can **accept the curl_cffi risk** -- either by investing in a Node.js binding, accepting browser-mode fallback for anti-bot sites, or keeping a thin Python shim for those 6 CLIs
- Playwright being **TS-native** is a major draw -- browser automation code will be cleaner and better typed
- You want generated CLIs to be **npm packages** for easier distribution to the JS/TS developer audience
- You are comfortable that the 14 existing Python CLIs will eventually be **deprecated or ported**, not maintained in parallel

### Neutral Factors (don't change the decision):

- **Plugin scripts** (parse-trace.py, analyze-traffic.py, etc.) stay Python regardless. They are developer-side tools, not end-user code.
- **Capture phase** (Phase 1) is already TS-adjacent -- it uses `npx @playwright/cli`. No migration needed.
- **Skill Markdown files** are language-agnostic in structure. The code examples within them change, but the process doesn't.

---

## 7. Recommendation

**Recommended strategy: Dual Output with a Phase 3 decision gate.**

### Justification

1. **The curl_cffi gap is real and unresolved.** 43% of existing CLIs depend on TLS fingerprint impersonation. Committing to full replacement before solving this problem risks either (a) shipping CLIs that get blocked by anti-bot systems, or (b) maintaining a Python escape hatch anyway, which negates the simplicity benefit.

2. **The 14 existing Python CLIs represent ~38,400 lines of battle-tested code.** Porting them is expensive (22-26 days just for the ports, plus debugging). Most of these CLIs work today. Porting introduces regression risk with no feature benefit to end users.

3. **Dual output lets you validate incrementally.** Port gh-trending and hackernews in Phase 2. If TS generation works well and the DX is better, the argument for full replacement gets stronger. If hidden problems emerge (runtime performance, edge cases, ecosystem gaps), you haven't committed.

4. **The Phase 3 decision gate is the key.** If curl_cffi gets a viable TS equivalent (or if `got-scraping` matures enough), switch to full replacement. If not, dual output is the only viable path. Making that decision today, before the research, is premature.

5. **Playwright being TS-native is a genuine advantage**, but it only affects the auth login flow (3 CLIs) and the capture phase (which is already Node.js). It doesn't outweigh the curl_cffi gap for the other 6 CLIs.

### Concrete Next Steps

1. **Now**: Start Phase 1 (TS boilerplate templates). This work is required for both strategies.
2. **Week 3**: Port gh-trending to TS. This is the lowest-risk validation.
3. **Week 4**: Port hackernews to TS. This validates auth and command complexity.
4. **Week 5**: Begin curl_cffi research. Benchmark got-scraping, node-curl-impersonate, and Playwright-as-HTTP-client against reddit and pexels.
5. **Week 8**: Decision gate. Evaluate Phase 3 results. Choose dual-output or full-replacement based on anti-bot solution quality.

### What NOT to do

- Do not port notebooklm or stitch (the largest, most complex CLIs) until Phase 3 validates the approach on simpler targets
- Do not rewrite the plugin scripts (parse-trace.py, etc.) in TypeScript -- they work fine in Python and are not end-user-facing
- Do not try to maintain feature parity between Python and TS versions of the same CLI -- if a CLI is ported, deprecate the Python version
- Do not adopt oclif for the CLI framework -- its opinion overhead (plugin system, config management, update mechanism) conflicts with the project's lightweight, single-binary philosophy

---

## Appendix A: TS Library Mapping

Quick reference for Python-to-TypeScript library equivalents used throughout this analysis.

| Python Library | TS Equivalent | Parity | Notes |
|---|---|---|---|
| Click | Commander.js | High | Both support groups, options, arguments. Commander lacks `invoke_without_command`. |
| httpx | got / ky / undici | High | All support timeouts, cookies, redirects. `got` has the richest API. |
| curl_cffi | **No equivalent** | None | The critical gap. See RISK-1. |
| BeautifulSoup4 | cheerio | High | Near-identical API for CSS selector queries. |
| Rich | chalk + cli-table3 + ora | Medium | No single library. Needs composition of 2-3 packages. |
| playwright (Python) | playwright (TS) | **Native** | TS is the primary language for Playwright. Better types, better docs. |
| camoufox | puppeteer-extra-plugin-stealth | Medium | Different engine (Firefox vs Chrome). Both work, arms race continues. |
| pytest | vitest / jest | High | vitest is faster, jest has larger ecosystem. Both work. |
| vcrpy (cassette recording) | nock / msw | High | nock is the closest to VCR.py's record/replay model. |
| shlex (argument parsing) | shell-quote | High | Direct equivalent for REPL argument splitting. |

## Appendix B: TS Naming Convention Mapping

| Python Convention | TypeScript Convention |
|---|---|
| `cli_web/<app>/` (namespace package) | `@cli-web/<app>/` (npm scope) or `cli-web-<app>/src/` |
| `cli_web/<app>/<app>_cli.py` (entry point) | `src/index.ts` or `src/cli.ts` |
| `core/exceptions.py` | `src/core/errors.ts` |
| `core/client.py` | `src/core/client.ts` |
| `commands/<resource>.py` | `src/commands/<resource>.ts` |
| `utils/helpers.py` | `src/utils/helpers.ts` |
| `setup.py` + `pip install -e .` | `package.json` + `npm link` |
| `find_namespace_packages` | `"bin"` field in package.json |
| `@click.group()` / `@click.command()` | `program.command()` (Commander.js) |
| `@click.option("--json")` | `.option("--json")` (Commander.js) |
| `ctx.obj["json"]` | `program.opts().json` or custom context |
| `pytest -v -s` | `vitest run` or `jest --verbose` |
