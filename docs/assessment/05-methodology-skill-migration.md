# Methodology Skill Migration Analysis (Python to TypeScript)

Assessment of `cli-anything-web-plugin/skills/methodology/SKILL.md` (449 lines),
`cli-anything-web-plugin/skills/boilerplate/SKILL.md` (816 lines), and
`cli-anything-web-plugin/HARNESS.md` (306 lines) for TypeScript CLI generation.

---

## 1. Section-by-Section Analysis

### 1.1 Prerequisites (Hard Gate) -- Lines 24-41

**What stays the same**: The prerequisite checks (`raw-traffic.json` exists, auth state
captured) are entirely language-agnostic. The site profile classifications (auth+CRUD,
auth+read-only, no-auth+CRUD, no-auth+read-only) do not change.

**What changes**: Nothing. This section references no Python-specific artifacts.

### 1.2 Step A: Analyze (API Discovery) -- Lines 45-117

**What stays the same**: Almost everything. Traffic analysis, protocol detection, endpoint
grouping, data model detection, and auth pattern detection are all language-neutral.
The protocol detection table (REST, GraphQL, gRPC-Web, batchexecute, custom RPC,
HTML scraping) remains identical -- the same protocols need the same detection logic
regardless of target language.

**What changes**: Minor wording updates only -- `<APP>.md` references TypeScript
types (interfaces, type unions) instead of Python types, and "Click command group"
becomes "Commander command group". See Section 2.2 for the full CLI framework mapping.

### 1.3 Step B: Implement (Code Generation) -- Lines 120-387

This is the section with the most changes. Almost every subsection references
Python-specific tooling, patterns, or idioms.

#### 1.3.1 Study Existing CLIs First -- Lines 122-152

**What changes**: The reference CLI table must point to TypeScript implementations
once they exist. During the transition period, Python reference CLIs remain useful
for understanding the API protocol patterns, but the code-level patterns
(`core/client.py`, Click commands, `core/auth.py`) need new TS exemplars.

The instruction "Copy the encoder/decoder architecture" for batchexecute is
language-neutral at the algorithm level, but all code snippets switch from Python
to TypeScript.

#### 1.3.2 Design Before You Code -- Lines 154-166

**What stays the same**: Mapping endpoints to command groups, CRUD-to-subcommand
mapping, auth design, REPL design. These are all language-agnostic design decisions.

**What changes**: "Click command group" becomes "Commander command group",
`repl_skin.py` becomes `repl-skin.ts`. Config path (`~/.config/cli-web-<app>/`)
stays the same. See Section 2.2 for the full framework mapping.

#### 1.3.3 Package Structure -- Lines 168-173

See Section 4 below for the full side-by-side comparison. The key structural
change: Python namespace packages (`cli_web/` with NO `__init__.py`) have no
direct TypeScript analog. TypeScript uses `src/` with barrel `index.ts` exports.

#### 1.3.4 Step B.0: Scaffold Core Modules -- Lines 175-182

**What changes**: The boilerplate skill (816 lines) needs a complete rewrite for
TypeScript templates. The concept (generate core modules from templates before
writing implementation code) stays, but every template file changes.

See Section 2 for the full instruction mapping table covering the boilerplate skill.

#### 1.3.5 Implementation Rules -- Lines 184-268

This subsection has the densest concentration of Python-specific instructions.
Each rule needs a TypeScript equivalent:

**`exceptions.py` rule (line 186)**

Python uses class-based exception hierarchy with inheritance
(`AppError -> AuthError -> ...`). TypeScript does not have checked exceptions or
a standard exception hierarchy pattern.

TypeScript approach: Custom error classes extending `Error`, or (more idiomatically)
a discriminated union result type. The class-based approach maps more directly:

```typescript
// Class-based (closest match to current pattern)
class AppError extends Error {
  constructor(message: string, public readonly code: string) { super(message); }
  toJSON() { return { error: true, code: this.code, message: this.message }; }
}
class AuthError extends AppError {
  constructor(message: string, public readonly recoverable = true) {
    super(message, "AUTH_EXPIRED");
  }
}

// Result-type alternative (more idiomatic TS)
type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorInfo };
```

The class-based approach is recommended for migration because it preserves the
existing error-handling architecture (catch by type, retry on recoverable,
structured JSON output) without rearchitecting every command.

**`client.py` rule (lines 188-205)**

| Python pattern | TypeScript equivalent |
|---|---|
| `httpx.Client(base_url=...)` | `fetch()` with base URL prefix, or `undici` / `got` |
| `curl_cffi` with `impersonate="chrome"` | No direct equivalent in Node.js ecosystem. Options: (a) `got` with custom TLS config, (b) spawn `curl --impersonate` via child_process, (c) use `playwright` for anti-bot. This is a **significant gap**. |
| Context manager (`with client:`) | `using` (TS 5.2 Disposable) or try/finally |
| Status code -> exception mapping | Same logic, different syntax |
| Auth retry (single retry on 401/403) | Same logic, async/await pattern |

The `curl_cffi` gap is the most significant migration risk. See Section 5.

**`auth.py` rule (lines 207-219)**

| Python pattern | TypeScript equivalent |
|---|---|
| `sync_playwright()` with `launch_persistent_context()` | `playwright` npm package, same API surface |
| `chmod 600 auth.json` | `fs.chmodSync(path, 0o600)` |
| `asyncio.DefaultEventLoopPolicy()` Windows fix | Not needed -- Node.js has no asyncio event loop |
| Cookie domain priority logic | Same algorithm, different syntax |
| `json.loads` / `json.dumps` for auth.json | `JSON.parse` / `JSON.stringify` |

Playwright auth login is one of the smoothest migrations since the Playwright
Node.js API is nearly identical to the Python one.

**Anti-bot resilient client (lines 221-226)**

Same patterns (extract tokens via CDP, parse HTML for CSRF), but:
- `re.search(pattern, html)` becomes regex literal or `RegExp` in JS
- `BeautifulSoup` becomes `cheerio` (server-side jQuery-like HTML parser)

**RPC codec subpackage (lines 228-233)**

The `core/rpc/` subpackage structure translates directly:
- `types.py` -> `types.ts` (enum -> `const enum` or `as const` object)
- `encoder.py` -> `encoder.ts`
- `decoder.py` -> `decoder.ts`

Batchexecute encoding/decoding is string manipulation that ports straightforwardly.

**Progress feedback (line 235)**

| Python | TypeScript |
|---|---|
| `rich>=13.0` spinners | `ora` for spinners, `cli-progress` for bars, or `ink` for full React-style TUI |
| Suppress in `--json` mode | Same conditional logic |

**JSON error output (lines 237-238)**

Same structured output pattern. No migration concern.

**`handle_errors()` context manager (line 239)**

This is a **significant migration challenge**. Python's `@contextmanager` pattern
has no direct TS equivalent. Options:

```typescript
// Option A: Wrapper function with try/catch (recommended)
async function handleErrors<T>(jsonMode: boolean, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError) {
      if (jsonMode) console.log(JSON.stringify(err.toJSON()));
      else console.error(`Error: ${err.message}`);
      process.exit(1);
    }
    // ...
  }
}

// Usage in every command:
program.command("list").action(async (opts) => {
  await handleErrors(opts.json, async () => {
    // command body
  });
});

// Option B: Global error handler on Commander
program.exitOverride();
try { await program.parseAsync(); }
catch (err) { /* centralized handling */ }
```

Option A preserves the per-command granularity. Option B is simpler but loses
the per-command `jsonMode` context.

**Generation commands with `--wait`, `--retry`, `--output` (line 241)**

Same flags, same logic. The `poll_until_complete` helper translates directly
to an async function with `setTimeout`-based delays.

**Windows UTF-8 fix (lines 243-249)**

Not needed in Node.js. Node handles UTF-8 natively. This entire section is deleted.

**HTML table parser rule (lines 250-253)**

`BeautifulSoup` becomes `cheerio`. Same philosophy (extract ALL visible columns).

**Entry point and namespace (lines 254-256)**

| Python | TypeScript |
|---|---|
| `setup.py` `console_scripts` entry point | `package.json` `"bin"` field |
| `cli_web.*` namespace packages | `src/` directory, no namespace package concept |
| Copy `repl_skin.py` from plugin | Copy `repl-skin.ts` from plugin |

**`utils/helpers.py` (lines 257-269)**

Each helper has a direct TS equivalent:

| Python helper | TypeScript equivalent |
|---|---|
| `resolve_partial_id(partial, items)` | Same logic, generic function `resolvePartialId<T>(...)` |
| `handle_errors(json_mode)` context manager | `handleErrors(jsonMode, fn)` wrapper (see above) |
| `require_notebook(notebook_arg)` | `requireNotebook(notebookArg: string \| undefined)` |
| `sanitize_filename(name)` | `sanitizeFilename(name: string)` or `sanitize-filename` npm |
| `poll_until_complete(check_fn)` | `pollUntilComplete(checkFn, opts)` with async/await |
| `get_context_value(key)` / `set_context_value(key, value)` | `getContextValue(key)` / `setContextValue(key, value)` using `fs` |

### 1.4 REPL Implementation Rules -- Lines 271-345

**Bug 1: `shlex.split()` vs `line.split()`**

Python uses `shlex.split(line)` to handle quoted arguments. TypeScript equivalent:
- `shell-quote` npm package (`import { parse } from 'shell-quote'`)
- Or a minimal custom tokenizer (split on whitespace, respect quotes)

`shell-quote` is the standard solution. The `parse()` function returns an array
of tokens with quote handling, matching `shlex.split()` behavior.

**Bug 2: Never pass `**ctx.params` to `cli.main()` in REPL dispatch**

This is Click-specific. Commander does not have the same `ctx.params` footgun.
In Commander, REPL dispatch works differently:

```typescript
// Python (Click): cli.main(args=replArgs, standalone_mode=False)
// TypeScript (Commander): program.parse(replArgs, { from: "user" })
```

The Commander equivalent is `program.parse(args, { from: "user" })`. The
`standalone_mode=False` concept maps to Commander's `.exitOverride()` which
prevents `process.exit()` on help/error so the REPL can continue.

**Bug 3: Keep `_print_repl_help()` in sync**

Same rule applies regardless of language. The REPL help function must mirror
actual commands. No migration concern beyond renaming from Python to TS.

**Bug 4: Use positional arguments for natural REPL params**

| Python (Click) | TypeScript (Commander) |
|---|---|
| `@click.argument("query")` | `.argument("<query>")` |
| `@click.option("--query", required=True)` | `.requiredOption("--query <value>")` |

Same design principle: positional for single required values, options for
optional/named parameters.

### 1.5 Parallel Implementation -- Lines 347-387

**What stays the same**: The entire parallelization strategy. The subagent dispatch
pattern (Phase A sequential core, Phase B parallel commands, Phase C sequential
wiring) is language-agnostic. The dependency graph is identical:

```
Phase A: exceptions.ts -> client.ts -> auth.ts -> models.ts
Phase B: commands/*.ts (parallel), rpc/*.ts (parallel), tests (background)
Phase C: helpers.ts -> cli.ts -> index.ts -> package.json
```

**What changes**: File names in the parallelization table:

| Python file | TypeScript file |
|---|---|
| `commands/notebooks.py` | `commands/notebooks.ts` |
| `rpc/encoder.py`, `rpc/decoder.py` | `rpc/encoder.ts`, `rpc/decoder.ts` |
| `<app>_cli.py` | `cli.ts` |
| `__main__.py` | `index.ts` (bin entry) |
| `setup.py` | `package.json` |
| Copy `repl_skin.py` | Copy `repl-skin.ts` |

### 1.6 Mandatory Smoke Check -- Lines 391-409

**What changes**:

| Python smoke check | TypeScript smoke check |
|---|---|
| `pip install -e .` | `npm link` or `npm install -g .` (or `npx tsx src/cli.ts`) |
| `cli-web-<app> --help` | Same (binary name unchanged) |
| `cli-web-<app> auth status --json` | Same |
| `cli-web-<app> <resource> list --json` | Same |
| `python ${PLUGIN_ROOT}/scripts/phase-state.py complete <app>` | Same (phase-state script is plugin infrastructure, not generated code) |

The smoke check commands are CLI invocations that are language-agnostic from the
user's perspective. Only the install step changes.

---

## 2. Python-to-TypeScript Instruction Mapping

Comprehensive mapping of every Python-specific instruction found across the three
source files (methodology SKILL.md, boilerplate SKILL.md, HARNESS.md).

### 2.1 Packaging and Project Structure

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `setup.py` with `find_namespace_packages(include=["cli_web.*"])` | `package.json` with `"bin": { "cli-web-<app>": "./dist/cli.js" }` | No namespace package concept in TS |
| `cli_web/` namespace dir (NO `__init__.py`) | `src/` directory | Namespace packages are a Python-specific packaging feature |
| `<app>/` sub-package (HAS `__init__.py`) | Not needed -- `src/` is flat or uses barrel exports | `index.ts` replaces `__init__.py` |
| `__main__.py` for `python -m cli_web.<app>` | Not needed -- Node uses `bin` field in package.json | Or `"main"` field for programmatic import |
| `pip install -e .` for development | `npm link` or `tsx` for dev, `npm pack` for release | `tsconfig.json` `paths` for aliasing |
| `find_namespace_packages` in setup.py | Not applicable | TypeScript has no equivalent |
| `console_scripts` entry point | `"bin"` field in package.json | e.g., `"cli-web-reddit": "./dist/cli.js"` |
| `__version__ = "0.1.0"` in `__init__.py` | `"version": "0.1.0"` in package.json | Read at runtime via `import pkg from '../package.json'` or `createRequire` |
| `python -m pytest cli_web/<app>/tests/ -v -s` | `npm test` or `npx vitest run` | Test runner changes entirely |
| `CLI_WEB_FORCE_INSTALLED=1` env var for subprocess tests | Same env var, `process.env.CLI_WEB_FORCE_INSTALLED` | |

### 2.2 CLI Framework

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `import click` | `import { Command, Option } from 'commander'` | Commander.js is the closest Click equivalent |
| `@click.group(invoke_without_command=True)` | `program.action(defaultHandler)` on the root `Command` | Commander calls root `.action()` when no subcommand matches |
| `@click.command("list")` | `program.command("list")` | |
| `@click.option("--json", "json_mode", is_flag=True)` | `.option("--json", "Output as JSON")` | Commander stores in `opts.json` |
| `@click.argument("query")` | `.argument("<query>")` | Required positional |
| `@click.argument("query", required=False)` | `.argument("[query]")` | Optional positional (square brackets) |
| `@click.pass_context` / `ctx.obj` | Commander `.opts()` or custom state object | No direct `ctx.obj` equivalent; use a module-level config or pass through `.opts()` |
| `ctx.invoke(repl)` for default REPL | Call REPL function directly from root `.action()` | |
| `cli.main(args=replArgs, standalone_mode=False)` | `program.parse(replArgs, { from: "user" })` with `.exitOverride()` | `.exitOverride()` prevents process.exit in REPL |
| `click.echo(msg, err=True)` | `console.error(msg)` | |
| `click.secho(msg, fg="red")` | `chalk.red(msg)` via `chalk` package | |
| `click.BadParameter(msg)` | `commander.InvalidArgumentError(msg)` | |
| `click.UsageError(msg)` | Throw error; Commander handles it | |
| `@click.group()` for subcommands | `.command("resource").description(...)` then chain subcommands | Commander uses chaining or `addCommand()` |

### 2.3 HTTP Client

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `httpx.Client(base_url=..., timeout=...)` | `fetch()` with manual base URL, or `got.extend({ prefixUrl })` | Node 18+ has native `fetch` |
| `httpx.Timeout(connect=10, read=30, write=30, pool=30)` | `AbortController` with `setTimeout` for per-request timeouts; `got` supports `timeout` option natively | Native fetch lacks granular timeout control |
| `resp = client.request(method, path, **kwargs)` | `const resp = await fetch(url, { method, ...opts })` | All TS HTTP is async |
| `resp.json()` | `await resp.json()` | Async in fetch |
| `resp.text` | `await resp.text()` | Async in fetch |
| `resp.status_code` | `resp.status` | Property name difference |
| `httpx.ConnectError` | `TypeError` from fetch (network), or `got.RequestError` | Fetch error types are less specific |
| `httpx.TimeoutException` | `AbortError` from AbortController timeout | |
| `curl_cffi.requests.Session(impersonate="chrome")` | **No direct equivalent.** See Section 5 (Breaking Changes). | Major gap |
| `from bs4 import BeautifulSoup` | `import * as cheerio from 'cheerio'` | cheerio is the standard Node HTML parser |
| `BeautifulSoup(html, "html.parser")` | `cheerio.load(html)` | |
| `soup.select(".class")` | `$(".class")` (cheerio uses jQuery syntax) | |
| Context manager `with client:` / `__enter__`/`__exit__` | `using` keyword (TS 5.2+) or try/finally with `.close()` | `Symbol.dispose` |

### 2.4 Auth and Security

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `from playwright.sync_api import sync_playwright` | `import { chromium } from 'playwright'` | Node playwright is async-first |
| `sync_playwright().start()` | `await chromium.launch()` | All async in Node |
| `launch_persistent_context(user_data_dir)` | `await chromium.launchPersistentContext(userDataDir)` | Nearly identical API |
| `context.storage_state()` | `await context.storageState()` | camelCase in Node |
| `asyncio.DefaultEventLoopPolicy()` Windows fix | Not needed | Node has no asyncio |
| `json.loads(Path(auth_file).read_text())` | `JSON.parse(fs.readFileSync(authFile, 'utf-8'))` | |
| `os.chmod(auth_file, 0o600)` | `fs.chmodSync(authFile, 0o600)` | |
| `os.environ.get("CLI_WEB_<APP>_AUTH_JSON")` | `process.env.CLI_WEB_<APP>_AUTH_JSON` | |
| `Path.home() / ".config" / "cli-web-<app>"` | `path.join(os.homedir(), '.config', 'cli-web-<app>')` | Or use `xdg-basedir` / `env-paths` npm package |

### 2.5 Error Handling and Output

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| Class hierarchy `AppError -> AuthError, ...` | Class hierarchy `AppError extends Error`, `AuthError extends AppError` | TS classes support this |
| `@contextmanager` + `yield` for `handle_errors()` | Wrapper function `handleErrors(jsonMode, fn)` | See Section 1.3.5 |
| `raise SystemExit(1)` | `process.exit(1)` | |
| `raise SystemExit(130)` for KeyboardInterrupt | `process.on('SIGINT', () => process.exit(130))` | |
| `json.dumps(data, indent=2, ensure_ascii=False, default=str)` | `JSON.stringify(data, null, 2)` | No `ensure_ascii` or `default` -- use a replacer function for custom serialization |
| `from rich.console import Console` | `import ora from 'ora'` for spinners; `import { table } from 'table'` for tables | Or `chalk` + `cli-table3` |
| `rich.progress` bars | `cli-progress` or `ora` | |
| `rich.table.Table()` | `cli-table3` or `chalk` + manual formatting | |

### 2.6 Data Modeling

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `from dataclasses import dataclass` | `interface` or `type` alias | TS interfaces are the standard approach |
| `@dataclass` class with typed fields | `interface Notebook { id: string; title: string; }` | |
| `dict` with string keys | `Record<string, unknown>` or specific interface | |
| `list[dict]` | `Array<SomeInterface>` | |
| `Optional[str]` / `str \| None` | `string \| undefined` or `string?` | |
| `Enum` class | `const enum` or `as const` object | `as const` is more idiomatic TS |

### 2.7 REPL

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `import shlex; shlex.split(line)` | `import { parse } from 'shell-quote'` | Or custom tokenizer |
| `import readline` (history, completion) | `import * as readline from 'node:readline'` | Node built-in |
| `readline.set_completer(completer)` | `rl.on('line', handler)` + custom completion via `completer` option | |
| `standalone_mode=False` for REPL dispatch | `.exitOverride()` on Commander program | Prevents process.exit on help/error |
| `ctx.obj["json"]` propagation | Module-level state or options object | |

### 2.8 Testing

| Python Instruction | TypeScript Equivalent | Notes |
|---|---|---|
| `python -m pytest` | `npx vitest run` or `npx jest` | vitest recommended for speed |
| `pytest.fixture` | `beforeEach` / `afterEach` | |
| `unittest.mock.patch` | `vi.mock()` (vitest) or `jest.mock()` | |
| `subprocess.run(["cli-web-<app>", ...])` | `child_process.execSync("cli-web-<app> ...")` | |
| `_resolve_cli("cli-web-<app>")` for subprocess tests | `which("cli-web-<app>")` via `which` npm or `child_process.execSync("which cli-web-<app>")` | |
| `conftest.py` for shared fixtures | `vitest.config.ts` setup files, or shared test utility module | |

---

## 3. Draft "methodology-ts" Skill Outline

Below is a high-level outline of what a TypeScript-targeting methodology skill
would look like. The overall section structure mirrors the Python version with
changes noted at each point.

```
---
name: methodology-ts
description: >
  Analyze captured HTTP traffic, design CLI architecture, and implement the
  TypeScript CLI package. Phase 2: parse raw-traffic.json, identify protocol
  type, map endpoints, design Commander command groups, implement with parallel
  subagents.
version: 0.1.0
---

# CLI-Anything-Web Methodology — TypeScript Target (Phase 2)

## Prerequisites (Hard Gate)
  [UNCHANGED from Python version]

## Step A: Analyze (API Discovery)
  [UNCHANGED — protocol detection, endpoint grouping, data model,
   auth pattern identification are all language-agnostic]
  
  Minor change: <APP>.md output mentions TypeScript types instead
  of Python types in the data model section.

## Step B: Implement (Code Generation)

  ### Study Existing CLIs First
    - Reference CLI table points to TypeScript implementations
    - Same protocol categories (REST, GraphQL, batchexecute, HTML scraping)
    - Key files: core/client.ts, core/auth.ts, commands/*.ts

  ### Design Before You Code
    [MOSTLY UNCHANGED]
    - "Commander command group" replaces "Click command group"
    - "branded banner via repl-skin.ts" replaces "repl_skin.py"

  ### Package Structure
    [NEW — see Section 4 for full comparison]
    - src/ replaces cli_web/<app>/
    - package.json replaces setup.py
    - tsconfig.json (new, required)
    - No namespace package concept

  ### Step B.0: Scaffold Core Modules
    - References boilerplate-ts skill (new)
    - Same concept: generate core/ skeleton, then fill in

  ### Implementation Rules
    - exceptions.ts: Same class hierarchy, extends Error
    - client.ts: fetch() or got, async/await throughout
      * NEW: Anti-bot strategy section (curl_cffi gap)
      * NEW: got vs fetch decision criteria
    - auth.ts: Playwright Node.js API (async, not sync)
      * DELETE: Windows asyncio event loop fix
      * DELETE: sync_playwright references
    - RPC codec (core/rpc/): Same subpackage, .ts files
    - Progress: ora + chalk replaces rich
    - JSON error output: [UNCHANGED concept]
    - handleErrors() wrapper function: [REPLACES contextmanager]
    - --wait, --retry, --output: [UNCHANGED flags, async implementation]
    - DELETE: Windows UTF-8 fix (not needed in Node)
    - HTML parsing: cheerio replaces BeautifulSoup
    - Entry point: package.json bin field
    - Copy repl-skin.ts from plugin
    - utils/helpers.ts: Same helpers, async versions

  ### REPL Implementation Rules
    1. shell-quote parse() replaces shlex.split()
    2. .exitOverride() replaces standalone_mode=False
    3. Keep REPL help in sync [UNCHANGED rule]
    4. .argument("<query>") replaces @click.argument [UNCHANGED principle]

  ### Parallel Implementation
    [UNCHANGED strategy — same dependency graph, different file names]

    Phase A: exceptions.ts -> client.ts -> auth.ts -> models.ts
    Phase B (parallel):
      - commands/notebooks.ts
      - commands/sources.ts
      - rpc/encoder.ts + rpc/decoder.ts
      - test files (background)
    Phase C: helpers.ts -> cli.ts -> index.ts -> package.json

## Mandatory Smoke Check
  - npm link (replaces pip install -e .)
  - cli-web-<app> --help [UNCHANGED]
  - cli-web-<app> auth status --json [UNCHANGED]
  - cli-web-<app> <resource> list --json [UNCHANGED]
  - Same red flags (wrb.fr, af.httprm in output)

## Next Step
  [UNCHANGED — invoke testing-ts skill]

## Reference Files
  [Same reference categories, new TypeScript examples]:
  - references/exception-hierarchy-example.ts
  - references/client-architecture-example.ts
  - references/polling-backoff-example.ts
  - references/rich-output-example.ts (renamed: cli-output-example.ts)
  - references/helpers-module-example.ts
  - references/traffic-patterns.md [UNCHANGED]
  - references/auth-strategies.md [UPDATED for Playwright Node API]
  - references/google-batchexecute.md [UNCHANGED protocol docs]
  - references/ssr-patterns.md [UNCHANGED]
```

Estimated line count: roughly the same (400-470 lines). The structure is nearly
identical -- most changes are find-and-replace of Python idioms with TS idioms.

---

## 4. Package Structure Comparison

### Side-by-Side Layout

```
Python:                              TypeScript:
<app>/agent-harness/                 <app>/agent-harness/
  <APP>.md                             <APP>.md
  README.md                            README.md
  setup.py                             package.json
  (none)                               tsconfig.json
  cli_web/                             src/
    (NO __init__.py)                     index.ts          (bin entry point)
    <app>/                               cli.ts            (Commander setup + REPL)
      __init__.py                        (none needed)
      __main__.py                        (none needed)
      <app>_cli.py                       core/
      core/                                exceptions.ts
        __init__.py                        client.ts
        exceptions.py                      auth.ts         (if auth needed)
        client.py                          session.ts      (if stateful)
        auth.py                            models.ts
        session.py                         rpc/            (if non-REST)
        models.py                            types.ts
        rpc/                                 encoder.ts
          __init__.py                        decoder.ts
          types.py                       commands/
          encoder.py                       <resource>.ts   (one per group)
          decoder.py                     utils/
      commands/                            helpers.ts
        __init__.py                        repl-skin.ts
        <resource>.py                      output.ts
      utils/                               config.ts
        __init__.py                    tests/
        helpers.py                       core.test.ts
        repl_skin.py                     e2e.test.ts
        output.py                        TEST.md
        config.py
      tests/
        __init__.py
        test_core.py
        test_e2e.py
        TEST.md
```

### Key Structural Differences

| Aspect | Python | TypeScript |
|---|---|---|
| **Namespace mechanism** | `cli_web/` dir with no `__init__.py` (PEP 420 namespace package) | No equivalent -- `src/` is the root, no namespace needed |
| **Sub-package init** | `__init__.py` in every directory with `__version__` | `index.ts` barrel exports only where needed |
| **Entry point** | `setup.py` `console_scripts` -> `cli_web/<app>/<app>_cli:cli` | `package.json` `"bin"` -> `./dist/cli.js` (compiled) or `./src/cli.ts` (via tsx) |
| **Module resolution** | `from .core.client import AppClient` | `import { AppClient } from './core/client.js'` (ESM) |
| **Dev install** | `pip install -e .` (editable) | `npm link` or run via `npx tsx src/cli.ts` |
| **Distribution** | `python setup.py sdist bdist_wheel` -> PyPI | `npm pack` -> npm registry, or compile to single JS file |
| **Test location** | `cli_web/<app>/tests/` (inside package) | `tests/` (sibling to `src/`, standard TS convention) |
| **Config files** | `setup.py` only | `package.json` + `tsconfig.json` (two files minimum) |

### package.json Template

```json
{
  "name": "cli-web-<app>",
  "version": "0.1.0",
  "description": "CLI for <AppName>",
  "type": "module",
  "bin": {
    "cli-web-<app>": "./dist/cli.js"
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsx src/cli.ts",
    "test": "vitest run",
    "test:e2e": "vitest run tests/e2e.test.ts"
  },
  "dependencies": {
    "commander": "^12.0.0",
    "chalk": "^5.3.0",
    "ora": "^8.0.0",
    "cli-table3": "^0.6.0"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "tsx": "^4.0.0",
    "vitest": "^1.0.0",
    "@types/node": "^20.0.0"
  }
}
```

### tsconfig.json Template

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "declaration": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

---

## 5. Breaking Changes

Patterns from the Python methodology that do not translate cleanly to TypeScript.

### 5.1 curl_cffi TLS Fingerprint Impersonation (HIGH RISK)

**Python**: `curl_cffi` with `impersonate="chrome"` uses libcurl's TLS fingerprint
impersonation to bypass Cloudflare, AWS WAF, and generic bot detection. This is
used by 6 of 14 generated CLIs (reddit, booking, pexels, unsplash, producthunt,
chatgpt).

**TypeScript gap**: No equivalent npm package exists with the same capability.
Node.js `fetch` and `got` use Node's built-in TLS stack, which has a distinct
fingerprint that bot detectors identify.

**Mitigation options**:
1. **`curl-impersonate` via child_process**: Shell out to the curl-impersonate
   binary. Requires the user to install curl-impersonate separately. Adds latency
   and complexity.
2. **`playwright` for all requests**: Use headless browser for every HTTP call.
   Works but is much heavier (memory, startup time) than a simple HTTP client.
3. **`got` with custom TLS**: Manually configure TLS ciphers and extensions to
   mimic Chrome. Fragile -- Chrome updates its fingerprint regularly.
4. **Hybrid**: Use `playwright` to obtain session cookies/tokens, then use
   native `fetch` for subsequent API calls. Works for sites where the challenge
   is a one-time gate, not per-request.
5. **`node-curl-impersonate`**: A nascent npm binding to curl-impersonate.
   Less mature than `curl_cffi` but directly equivalent in concept.

**Assessment**: This is the single largest migration risk. 43% of current CLIs
depend on `curl_cffi`. The recommended approach is option 4 (hybrid) for most
cases, falling back to option 5 as it matures.

### 5.2 Click's `standalone_mode=False` for REPL Dispatch (MEDIUM)

**Python**: Click's `standalone_mode=False` prevents the CLI from calling
`sys.exit()` after a command completes, which is essential for REPL mode where
the program must continue running after each command.

**TypeScript**: Commander's `.exitOverride()` serves the same purpose but works
differently. It throws a `CommanderError` instead of calling `process.exit()`.
The REPL loop must catch `CommanderError` and continue, but also must distinguish
between "help requested" (continue) and "fatal error" (show error, continue).

```typescript
program.exitOverride();
try {
  await program.parseAsync(args, { from: "user" });
} catch (err) {
  if (err instanceof CommanderError) {
    if (err.code === "commander.helpDisplayed") continue;
    if (err.code === "commander.version") continue;
    // Other codes: show error in REPL
  }
}
```

This is manageable but requires more boilerplate than the Python pattern. The
REPL dispatch section of the methodology skill needs explicit guidance on
handling `CommanderError` codes.

### 5.3 Python's `@contextmanager` for Error Handling (MEDIUM)

**Python**: The `handle_errors(json_mode)` context manager wraps every command
body in a try/catch that maps exceptions to JSON output or colored stderr.

**TypeScript**: No `@contextmanager` equivalent. The replacement is a higher-order
function:

```typescript
async function handleErrors<T>(jsonMode: boolean, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (err) { /* error mapping logic */ }
}
```

This changes every command's structure. Instead of:
```python
with handle_errors(json_mode):
    result = client.list_items()
```

It becomes:
```typescript
await handleErrors(opts.json, async () => {
  const result = await client.listItems();
});
```

Every command must be written as a callback. This is a pervasive change but is
straightforward to enforce in the methodology skill.

### 5.4 Synchronous vs Asynchronous Code (MEDIUM)

**Python**: The current CLIs are fully synchronous. `httpx.Client` (not
`httpx.AsyncClient`), `sync_playwright()`, blocking `time.sleep()`.

**TypeScript**: Node.js HTTP is inherently async. `fetch()` returns a Promise.
Playwright Node API is async. This means every command handler must be `async`
and every HTTP call must be `await`ed.

This is not a "breaking change" in the sense of being impossible -- it is simply
a different paradigm. But it means the methodology skill must consistently
instruct async patterns, and the REPL dispatch must handle Promise chains
correctly.

Specific impacts:
- `poll_until_complete` uses `await new Promise(r => setTimeout(r, delay))`
  instead of `time.sleep(delay)`
- Client methods all return `Promise<T>` instead of `T`
- Commander action handlers are `async (opts) => { ... }`

### 5.5 Python `re` Module vs JavaScript RegExp (LOW)

**Python**: Auth token extraction uses `re.search(pattern, html)` with named
groups and verbose patterns.

**TypeScript**: JavaScript `RegExp` supports named groups (`(?<name>...)`) since
ES2018. The patterns port directly:

```python
# Python
m = re.search(r'"SNlM0e"\s*:\s*"([^"]+)"', html)
token = m.group(1) if m else None
```

```typescript
// TypeScript
const m = html.match(/"SNlM0e"\s*:\s*"([^"]+)"/);
const token = m?.[1] ?? null;
```

Low risk. All regex patterns in the methodology references port cleanly.

### 5.6 Camoufox (Stealth Firefox) for Managed Challenges (LOW-MEDIUM)

**Python**: `camoufox` (`pip install camoufox`) provides a stealth Firefox browser
for sites with Cloudflare managed challenges where even `curl_cffi` fails.

**TypeScript**: Camoufox is Python-only. The equivalent in Node.js would be
`playwright-extra` with `puppeteer-extra-plugin-stealth` adapted for Playwright,
or `rebrowser-playwright`. These are less mature but serve the same purpose.

Only one CLI (chatgpt) currently uses camoufox, so this is a narrow impact.

### 5.7 Trivial Removals (NONE)

The following Python-specific patterns disappear in TypeScript with no migration
effort: `from __future__ import annotations` (TS resolves types at compile time),
`__all__` and namespace package export control (TS uses explicit `export`
statements and barrel `index.ts` files), and `setup.py` dynamic metadata
(`package.json` is static JSON; version is set once and read at runtime).

---

## Summary

### Migration Effort by Section

| Methodology Section | Effort | Reason |
|---|---|---|
| Prerequisites | None | Language-agnostic |
| Step A (Analyze) | Minimal | Language-agnostic with minor wording changes |
| Step B (Implement) | **High** | Every code template, every example, every rule |
| REPL Rules | Medium | Different libraries (shell-quote, Commander), same concepts |
| Parallel Implementation | Minimal | Same strategy, different file names |
| Smoke Check | Low | `npm link` replaces `pip install -e .`, rest unchanged |
| Boilerplate Skill | **High** | All 816 lines of templates must be rewritten in TS |
| HARNESS.md | Medium | Structural descriptions change, philosophy unchanged |

### Migration Risk Summary

| Risk | Severity | Affected CLIs | Mitigation |
|---|---|---|---|
| curl_cffi TLS impersonation gap | **High** | 6 of 14 (43%) | Hybrid playwright + fetch, or node-curl-impersonate |
| All code becomes async | Medium | All CLIs | Consistent async patterns in methodology |
| contextmanager -> wrapper function | Medium | All CLIs | Template the pattern in boilerplate skill |
| Commander REPL dispatch | Medium | All CLIs | Explicit CommanderError handling guidance |
| Camoufox unavailable | Low-Medium | 1 CLI (chatgpt) | playwright-extra with stealth plugin |
| Rich -> ora/chalk/cli-table3 | Low | All CLIs | Multiple npm packages replace one Python package |
