# Unit 7 -- Testing Strategy for TypeScript CLIs

Assessment of the TypeScript testing equivalent for the current Python testing approach
used by CLI-Anything-Web generated CLIs.

---

## 1. Framework Comparison: Vitest vs Jest

### Feature Matrix

| Criterion | Vitest | Jest |
|---|---|---|
| **TypeScript support** | Native via esbuild/swc, zero config | Requires `ts-jest` or `@swc/jest` transformer |
| **Speed** | Uses Vite's transform pipeline, parallel by default, on-demand transforms | Full project compilation, slower cold starts |
| **ESM support** | First-class ESM, no `--experimental-vm-modules` | Experimental, requires `--experimental-vm-modules` flag |
| **Mocking API** | `vi.mock()`, `vi.spyOn()`, `vi.fn()` -- Jest-compatible surface | `jest.mock()`, `jest.spyOn()`, `jest.fn()` |
| **Watch mode** | Uses Vite's HMR-aware dependency graph; re-runs only affected tests | File-system watcher, heuristic re-run |
| **Coverage** | Built-in `--coverage` via v8 or istanbul | Built-in via `--coverage`, istanbul-based |
| **Snapshot testing** | Yes, compatible with Jest snapshots | Yes, native |
| **Assertion library** | Chai `expect()` built-in, plus Jest-compatible `expect` | Jest `expect` built-in |
| **Concurrent tests** | `describe.concurrent()`, `it.concurrent()` | `--maxWorkers` parallelism, no per-test concurrency |
| **In-source testing** | Supported (test blocks inside source files) | Not supported |
| **Community & ecosystem** | Growing rapidly, Vite ecosystem | Largest ecosystem, most third-party tooling |
| **Configuration compatibility** | Can read `jest.config.ts` patterns | N/A -- is the standard |

### Recommendation: Vitest

Vitest is the recommended framework for TypeScript CLI testing. The justification:

1. **Zero-config TypeScript**: Generated CLIs will be TypeScript projects. Vitest handles `.ts`
   files natively without transformer configuration. Jest requires `ts-jest` or `@swc/jest`, adding
   a configuration surface and a common source of setup failures for generated CLIs.

2. **ESM-first**: Node.js CLIs increasingly use ESM. Vitest supports ESM natively. Jest's ESM
   support remains experimental and fragile.

3. **Jest-compatible API**: The mocking surface (`vi.mock`, `vi.fn`, `vi.spyOn`) mirrors Jest
   closely, so the testing skill's patterns transfer directly. Developers familiar with Jest can
   adopt Vitest without relearning.

4. **Speed matters for generated CLIs**: The testing skill runs the full suite during Phase 3 and
   again during Phase 4 standards review. Vitest's parallel-by-default execution and on-demand
   transforms reduce iteration time.

5. **`describe.concurrent()`**: Maps well to the Python pattern of running `test_core.py` and
   `test_e2e.py` as parallel subagents.

---

## 2. Test Layer Mapping

### Python-to-TypeScript Equivalence Table

| Python Layer | Python Tool | TypeScript Equivalent | TypeScript Tool |
|---|---|---|---|
| Pytest markers (`@pytest.mark.unit`, `.live`, `.subprocess`) | `conftest.py` `pytest_configure` | Vitest test tags + `describe` blocks | `vitest.config.ts` with `typecheck` and tag filtering |
| `unittest.mock.patch` (module-level patching) | `unittest.mock` | `vi.mock()` (module-level) + `vi.spyOn()` (instance-level) | Vitest built-in |
| `MagicMock()` / `patch.object` | `unittest.mock` | `vi.fn()` + `vi.mocked()` + msw for HTTP | Vitest + msw |
| `subprocess.run()` for CLI tests | `subprocess` | `execa` (typed, promise-based) | `execa` npm package |
| `_resolve_cli("cli-web-<app>")` | `shutil.which` + `sys.executable -m` fallback | `which` + `npx`/`tsx` fallback | `which` npm package |
| VCR.py cassettes | `vcrpy` + `pytest-recording` | msw (Mock Service Worker) with `msw/node` | `msw` npm package |
| `conftest.py` fixtures | `@pytest.fixture` | `beforeAll` / `beforeEach` / setup files | Vitest lifecycle hooks |
| `pytest.raises(ExceptionType)` | `pytest` | `expect(() => ...).toThrow(ErrorClass)` | Vitest `expect` |
| `pytest.fail("message")` | `pytest` | `expect.fail("message")` or `throw` in `beforeAll` | Vitest |
| `@pytest.mark.parametrize` | `pytest` | `it.each()` / `describe.each()` | Vitest built-in |
| `Click CliRunner` | `click.testing` | Direct function calls or subprocess via `execa` | N/A (Commander/yargs don't need test runners) |
| `capsys` (stdout capture) | `pytest` | `vi.spyOn(console, 'log')` or subprocess stdout | Vitest |

### Marker System Translation

Python `conftest.py`:
```python
def pytest_configure(config):
    config.addinivalue_line("markers", "unit: Fast unit tests (mocked HTTP, no network)")
    config.addinivalue_line("markers", "live: Live API tests that hit the real API")
    config.addinivalue_line("markers", "subprocess: Subprocess tests that invoke the installed CLI binary")
```

TypeScript `vitest.config.ts` equivalent:
```typescript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    // Tag-based filtering: vitest --grep "unit" or vitest --grep "e2e"
    // Tests self-declare their layer via describe block naming
    testTimeout: 30_000,     // subprocess/e2e tests need longer timeouts
    hookTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/fixtures/**'],
    },
  },
});
```

---

## 3. Full Working Test Examples

### 3a. `test-core.test.ts` -- Unit Tests with Mocked HTTP

```typescript
// cli_web/<app>/tests/test-core.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------- Exception hierarchy tests ----------

import {
  AppError,
  AuthError,
  RateLimitError,
  ServerError,
  NotFoundError,
  NetworkError,
} from '../core/exceptions.js';

describe('[unit] Exception hierarchy', () => {
  it('all exceptions inherit from AppError', () => {
    const classes = [AuthError, RateLimitError, ServerError, NotFoundError, NetworkError];
    for (const Cls of classes) {
      const err = new Cls('test');
      expect(err).toBeInstanceOf(AppError);
    }
  });

  it('AppError serializes to JSON error shape', () => {
    const err = new AppError('something broke', 'TEST_ERROR');
    const d = err.toDict();
    expect(d.error).toBe(true);
    expect(d.code).toBe('TEST_ERROR');
    expect(d.message).toContain('something broke');
  });

  it('RateLimitError includes retry_after', () => {
    const err = new RateLimitError(60);
    const d = err.toDict();
    expect(d.code).toBe('RATE_LIMITED');
    expect(d.retry_after).toBe(60);
  });

  it('AuthError is marked recoverable when specified', () => {
    const err = new AuthError('token expired', { recoverable: true });
    expect(err.recoverable).toBe(true);
  });

  it('NotFoundError includes resource in message', () => {
    const err = new NotFoundError('Item 123');
    expect(err.toDict().message).toContain('Item 123');
  });
});

// ---------- Model tests ----------

import { Story, Comment, User, SearchResult } from '../core/models.js';

describe('[unit] Story model', () => {
  it('toDict includes computed domain field', () => {
    const story = new Story({
      id: 123,
      title: 'Test Story',
      url: 'https://example.com/article',
      score: 42,
      by: 'testuser',
      time: 0,
      descendants: 5,
    });
    const d = story.toDict();
    expect(d.id).toBe(123);
    expect(d.title).toBe('Test Story');
    expect(d.domain).toBe('example.com');
    expect(d).toHaveProperty('age');
  });

  it('domain is empty string when no URL', () => {
    const story = new Story({ id: 1, title: 'T' });
    expect(story.domain).toBe('');
  });
});

describe('[unit] Comment model', () => {
  it('textPlain strips HTML tags', () => {
    const comment = new Comment({ id: 1, text: '<p>Hello <b>world</b></p>' });
    expect(comment.textPlain).toBe('Hello world');
  });

  it('textPlain unescapes HTML entities', () => {
    const comment = new Comment({ id: 1, text: '&amp; &lt;tag&gt;' });
    expect(comment.textPlain).toBe('& <tag>');
  });
});

// ---------- Client HTTP error handling tests ----------

import { AppClient } from '../core/client.js';

// Mock the global fetch (or the HTTP client module)
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('[unit] Client HTTP error handling', () => {
  let client: AppClient;

  beforeEach(() => {
    client = new AppClient();
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws RateLimitError on 429 with retry-after', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('Too Many Requests', {
        status: 429,
        headers: { 'retry-after': '30' },
      })
    );

    await expect(client.getStories('top')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(RateLimitError);
      expect((err as RateLimitError).retryAfter).toBe(30);
      return true;
    });
  });

  it('throws ServerError on 503', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('Service Unavailable', { status: 503 })
    );
    await expect(client.getStories('top')).rejects.toThrow(ServerError);
  });

  it('throws NotFoundError on 404', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('Not Found', { status: 404 })
    );
    await expect(client.getItem(999999999)).rejects.toThrow(NotFoundError);
  });

  it('throws NetworkError on fetch failure', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(client.getStories('top')).rejects.toThrow(NetworkError);
  });
});

// ---------- Client data parsing tests ----------

describe('[unit] Client data parsing', () => {
  let client: AppClient;

  beforeEach(() => {
    client = new AppClient();
    mockFetch.mockReset();
  });

  it('getStory builds Story model from API data', async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json({
        id: 123,
        title: 'Test Story',
        url: 'https://example.com',
        score: 42,
        by: 'user',
        time: 1700000000,
        descendants: 5,
        type: 'story',
      })
    );

    const story = await client.getStory(123);
    expect(story).toBeInstanceOf(Story);
    expect(story.id).toBe(123);
    expect(story.title).toBe('Test Story');
    expect(story.score).toBe(42);
  });
});

// ---------- Helper function tests ----------

import { resolvePartialId, sanitizeFilename, handleErrors } from '../utils/helpers.js';

describe('[unit] Helper functions', () => {
  it('resolvePartialId matches exact ID', () => {
    const items = [
      { id: '123', name: 'Alice' },
      { id: '456', name: 'Bob' },
    ];
    const result = resolvePartialId('456', items);
    expect(result.name).toBe('Bob');
  });

  it('resolvePartialId throws on ambiguous prefix', () => {
    const items = [
      { id: 'abc123', name: 'A' },
      { id: 'abc456', name: 'B' },
    ];
    expect(() => resolvePartialId('abc', items)).toThrow();
  });

  it('sanitizeFilename replaces invalid characters', () => {
    expect(sanitizeFilename('test/file:name*')).toBe('test_file_name_');
    expect(sanitizeFilename('')).toBe('untitled');
  });
});

// ---------- Parametrized tests ----------

describe('[unit] Coin string parsing', () => {
  it.each([
    ['150K', 150_000],
    ['1.2M', 1_200_000],
    ['1,234', 1_234],
    ['500', 500],
    ['', null],
    [null, null],
    ['N/A', null],
  ])('coinStrToInt(%s) === %s', (value, expected) => {
    expect(coinStrToInt(value)).toBe(expected);
  });
});
```

### 3b. `test-e2e.test.ts` -- Live E2E Tests with Auth Requirement

```typescript
// cli_web/<app>/tests/test-e2e.test.ts
import { describe, it, expect, beforeAll } from 'vitest';
import { AppClient } from '../core/client.js';
import { Story, Comment, User, SearchResult } from '../core/models.js';
import { loadAuth, validateAuth } from '../core/auth.js';
import { NotFoundError } from '../core/exceptions.js';

// ---------- Auth gate: FAIL, never skip ----------

let client: AppClient;

// For auth-required CLIs: fail hard if auth is not available
beforeAll(async () => {
  // No-auth CLIs simply create the client without auth checks
  client = new AppClient();

  // Auth-required CLIs must gate here:
  // const auth = await loadAuth();
  // if (!auth) {
  //   expect.fail(
  //     'Auth not configured. Run `cli-web-<app> auth login` before testing. ' +
  //     'Tests MUST NOT skip on missing auth -- this is a hard failure.'
  //   );
  // }
  // const validation = await validateAuth(auth);
  // if (!validation.valid) {
  //   expect.fail(`Auth expired or invalid: ${validation.message}. Re-run auth login.`);
  // }
  // client = new AppClient({ auth });
});

// ---------- E2E: Stories feed ----------

describe('[e2e] Stories feed', () => {
  it('top stories returns a non-empty list of Story models', async () => {
    const stories = await client.getStories('top', { limit: 5 });
    expect(stories.length).toBeGreaterThanOrEqual(1);
    for (const s of stories) {
      expect(s).toBeInstanceOf(Story);
    }
  });

  it('story has all required fields', async () => {
    const stories = await client.getStories('top', { limit: 1 });
    const story = stories[0];
    expect(story.id).toBeGreaterThan(0);
    expect(story.title).toBeTruthy();
    expect(story.by).toBeTruthy();
    expect(story.score).toBeGreaterThanOrEqual(0);
  });

  it('new stories returns results', async () => {
    const stories = await client.getStories('new', { limit: 5 });
    expect(stories.length).toBeGreaterThanOrEqual(1);
  });
});

// ---------- E2E: Story view + comments ----------

describe('[e2e] Story view', () => {
  it('get story by ID returns valid Story', async () => {
    const ids = await client.getStoryIds('top');
    const story = await client.getStory(ids[0]);
    expect(story).toBeInstanceOf(Story);
    expect(story.id).toBe(ids[0]);
    expect(story.title).toBeTruthy();
  });

  it('get comments returns Comment models', async () => {
    const stories = await client.getStories('top', { limit: 5 });
    const withComments = stories.find(s => s.descendants > 0);
    if (!withComments) {
      // This is acceptable to skip -- it is a data availability issue, not an auth issue
      return;
    }
    const comments = await client.getComments(withComments.id, { limit: 3 });
    expect(comments.length).toBeGreaterThanOrEqual(1);
    for (const c of comments) {
      expect(c).toBeInstanceOf(Comment);
      expect(c.by).toBeTruthy();
    }
  });
});

// ---------- E2E: User profile ----------

describe('[e2e] User profile', () => {
  it('get known user returns valid profile', async () => {
    const user = await client.getUser('dang');
    expect(user).toBeInstanceOf(User);
    expect(user.id).toBe('dang');
    expect(user.karma).toBeGreaterThan(0);
  });

  it('get nonexistent user throws NotFoundError', async () => {
    await expect(client.getUser('thisisanonexistentuser999999'))
      .rejects.toThrow(NotFoundError);
  });
});

// ---------- E2E: Search ----------

describe('[e2e] Search', () => {
  it('search stories returns SearchResult models', async () => {
    const results = await client.search('python', { tags: 'story', hitsPerPage: 5 });
    expect(results.length).toBeGreaterThanOrEqual(1);
    for (const r of results) {
      expect(r).toBeInstanceOf(SearchResult);
      expect(r.title).toBeTruthy();
    }
  });

  it('search by date returns results', async () => {
    const results = await client.search('javascript', { sortByDate: true, hitsPerPage: 3 });
    expect(results.length).toBeGreaterThanOrEqual(1);
  });
});

// ---------- E2E: Auth-required actions ----------
// Uncomment for auth-required CLIs:

// describe('[e2e] Auth-required actions', () => {
//   it('upvote story succeeds', async () => {
//     const ids = await client.getStoryIds('top');
//     const result = await client.upvote(ids[0]);
//     expect(result.success).toBe(true);
//     expect(result.action).toBe('upvoted');
//   });
// });

// ---------- E2E: Round-trip verification ----------

describe('[e2e] Round-trip verification', () => {
  it('list stories then get by ID produces consistent data', async () => {
    const stories = await client.getStories('top', { limit: 1 });
    const fromList = stories[0];
    const fromGet = await client.getStory(fromList.id);
    expect(fromGet.id).toBe(fromList.id);
    expect(fromGet.title).toBe(fromList.title);
  });
});

// ---------- E2E: JSON output sanity ----------

describe('[e2e] JSON output sanity', () => {
  it('story serialization has no protocol leaks', async () => {
    const stories = await client.getStories('top', { limit: 1 });
    const json = JSON.stringify(stories[0].toDict());
    expect(json).not.toContain('wrb.fr');
    expect(json).not.toContain('af.httprm');
  });
});
```

### 3c. `test-subprocess.test.ts` -- CLI Subprocess Tests with execa

```typescript
// cli_web/<app>/tests/test-subprocess.test.ts
import { describe, it, expect, beforeAll } from 'vitest';
import { execa, type ExecaReturnValue } from 'execa';
import { resolveCli } from './helpers/resolve-cli.js';

// ---------- CLI resolution ----------

let cliBin: string;
let cliArgs: string[];

beforeAll(async () => {
  const resolved = await resolveCli('cli-web-hackernews');
  cliBin = resolved.bin;
  cliArgs = resolved.prefixArgs;
});

async function run(
  ...args: string[]
): Promise<ExecaReturnValue> {
  return execa(cliBin, [...cliArgs, ...args], {
    timeout: 30_000,
    reject: false, // don't throw on non-zero exit -- we check manually
  });
}

// ---------- Basic CLI tests ----------

describe('[subprocess] CLI basics', () => {
  it('--help exits 0 and mentions the app', async () => {
    const result = await run('--help');
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toLowerCase()).toContain('hackernews');
  });

  it('--version exits 0 and shows version', async () => {
    const result = await run('--version');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/\d+\.\d+\.\d+/);
  });
});

// ---------- Stories command ----------

describe('[subprocess] Stories commands', () => {
  it('stories top --json returns valid JSON array', async () => {
    const result = await run('stories', 'top', '-n', '3', '--json');
    expect(result.exitCode).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(Array.isArray(data)).toBe(true);
    expect(data.length).toBeGreaterThanOrEqual(1);
    expect(data[0]).toHaveProperty('title');
    expect(data[0]).toHaveProperty('score');
  });

  it('stories view --json returns story with matching ID', async () => {
    // First get a real story ID
    const listResult = await run('stories', 'top', '-n', '1', '--json');
    expect(listResult.exitCode).toBe(0);
    const stories = JSON.parse(listResult.stdout);
    const storyId = stories[0].id;

    const viewResult = await run('stories', 'view', String(storyId), '--no-comments', '--json');
    expect(viewResult.exitCode).toBe(0);
    const data = JSON.parse(viewResult.stdout);
    expect(data.id).toBe(storyId);
  });
});

// ---------- Search command ----------

describe('[subprocess] Search commands', () => {
  it('search stories --json returns results', async () => {
    const result = await run('search', 'stories', 'python', '-n', '3', '--json');
    expect(result.exitCode).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(Array.isArray(data)).toBe(true);
    expect(data.length).toBeGreaterThanOrEqual(1);
  });
});

// ---------- User command ----------

describe('[subprocess] User commands', () => {
  it('user view --json returns user with karma', async () => {
    const result = await run('user', 'view', 'dang', '--json');
    expect(result.exitCode).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(data.id).toBe('dang');
    expect(data.karma).toBeGreaterThan(0);
  });
});

// ---------- Auth commands ----------

describe('[subprocess] Auth commands', () => {
  it('auth status --json returns login status', async () => {
    const result = await run('auth', 'status', '--json');
    expect(result.exitCode).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(data).toHaveProperty('logged_in');
  });

  it('auth --help exits 0', async () => {
    const result = await run('auth', '--help');
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toLowerCase()).toContain('login');
  });
});

// ---------- JSON output sanity (subprocess layer) ----------

describe('[subprocess] JSON output sanity', () => {
  it('--json output contains no raw RPC leaks', async () => {
    const result = await run('stories', 'top', '-n', '1', '--json');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('wrb.fr');
    expect(result.stdout).not.toContain('af.httprm');
  });

  it('--json error output is structured', async () => {
    // Attempt to view a nonexistent resource
    const result = await run('user', 'view', 'thisdoesnotexist99999', '--json');
    // Should exit non-zero with JSON error
    if (result.exitCode !== 0) {
      const data = JSON.parse(result.stdout || result.stderr);
      expect(data.error).toBe(true);
      expect(data).toHaveProperty('code');
      expect(data).toHaveProperty('message');
    }
  });
});
```

### 3d. Auth Gate Pattern -- FAIL, Never Skip

The Python approach uses `pytest.fail()` when auth is missing. The TypeScript equivalent:

```typescript
// In beforeAll for auth-required test suites:
beforeAll(async () => {
  const authData = await loadAuth();
  if (!authData) {
    // This is the TypeScript equivalent of pytest.fail()
    // It causes the entire describe block to fail, not skip
    expect.fail(
      'Auth not configured. Run `cli-web-<app> auth login` first.\n' +
      'Tests MUST fail on missing auth -- never skip.'
    );
  }

  const validation = await validateAuth(authData);
  if (!validation.valid) {
    expect.fail(
      `Auth is expired or invalid: ${validation.message}. ` +
      'Re-run `cli-web-<app> auth login`.'
    );
  }

  client = new AppClient({ auth: authData });
});
```

Key difference from Python: Vitest's `expect.fail()` throws synchronously, which aborts the
`beforeAll` hook and causes all tests in that `describe` block to fail. This mirrors `pytest.fail()`
behavior. Never use `it.skip()` or `describe.skip()` for auth gating.

---

## 4. VCR Equivalent: msw vs nock

### Comparison

| Criterion | msw (Mock Service Worker) | nock |
|---|---|---|
| **Architecture** | Intercepts at network level (Service Worker in browser, request interception in Node) | Monkey-patches Node's `http`/`https` modules |
| **HTTP client compatibility** | Works with `fetch`, `axios`, `got`, `undici`, any client | Works with `http`/`https`-based clients; `fetch` support is limited |
| **Recording mode** | Via `msw/http` + custom recorder handler | Built-in `nock.recorder.rec()` |
| **Cassette format** | JSON (custom, typically `handlers[]` arrays) | JSON (built-in, `nock.recorder.play()` output) |
| **TypeScript support** | First-class TypeScript, typed handlers | `@types/nock` available but less ergonomic |
| **Browser + Node** | Both (same handlers) | Node only |
| **Maintenance** | Active, large community, MSW v2+ stable | Mature, smaller community |
| **fetch() support** | Full native support | Requires workarounds for native `fetch` |

### Recommendation: msw

For TypeScript CLIs using `fetch` (the standard for modern Node.js), msw is the better choice.
nock's http-module patching does not intercept native `fetch` calls reliably. Since generated
TypeScript CLIs will use `fetch` (or `undici`), msw's network-level interception is essential.

### Recording Cassettes with msw

```typescript
// tests/helpers/record-cassettes.ts
// Run with: CLI_WEB_MSW_RECORD=1 vitest run tests/test-integration.test.ts

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const CASSETTE_DIR = join(import.meta.dirname, '..', 'cassettes');

interface CassetteEntry {
  method: string;
  url: string;
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

// Recording mode: intercept real responses and save them
export function createRecordingServer(): ReturnType<typeof setupServer> {
  const entries: CassetteEntry[] = [];

  const server = setupServer(
    http.all('*', async ({ request }) => {
      // Pass through to real network, but capture the response
      const response = await fetch(request.clone());
      const body = await response.json().catch(() => response.text());

      entries.push({
        method: request.method,
        url: request.url,
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body,
      });

      return HttpResponse.json(body, { status: response.status });
    })
  );

  return Object.assign(server, {
    saveCassette(name: string) {
      writeFileSync(
        join(CASSETTE_DIR, `${name}.json`),
        JSON.stringify(entries, null, 2)
      );
    },
  });
}

// Replay mode: serve from saved cassettes
export function createReplayServer(cassetteName: string): ReturnType<typeof setupServer> {
  const cassettePath = join(CASSETTE_DIR, `${cassetteName}.json`);
  if (!existsSync(cassettePath)) {
    throw new Error(
      `Cassette not found: ${cassettePath}. ` +
      'Record with: CLI_WEB_MSW_RECORD=1 vitest run'
    );
  }

  const entries: CassetteEntry[] = JSON.parse(readFileSync(cassettePath, 'utf-8'));

  const handlers = entries.map((entry) =>
    http[entry.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete'](
      entry.url,
      () => {
        return HttpResponse.json(entry.body, {
          status: entry.status,
          headers: entry.headers,
        });
      }
    )
  );

  return setupServer(...handlers);
}
```

### Integration Test Using Cassettes

```typescript
// tests/test-integration.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createReplayServer, createRecordingServer } from './helpers/record-cassettes.js';
import { AppClient } from '../core/client.js';

const isRecording = process.env.CLI_WEB_MSW_RECORD === '1';

describe('[vcr] Integration tests', () => {
  let server: ReturnType<typeof createReplayServer>;
  let client: AppClient;

  beforeAll(() => {
    server = isRecording
      ? createRecordingServer()
      : createReplayServer('list-stories');
    server.listen({ onUnhandledRequest: 'error' });
    client = new AppClient();
  });

  afterAll(() => {
    if (isRecording && 'saveCassette' in server) {
      (server as any).saveCassette('list-stories');
    }
    server.close();
  });

  it('list stories returns expected structure', async () => {
    const stories = await client.getStories('top', { limit: 5 });
    expect(stories.length).toBeGreaterThanOrEqual(1);
    expect(stories[0].id).toBeTruthy();
    expect(stories[0].title).toBeTruthy();
  });
});
```

### Cassette Format and Storage

```
cli_web/<app>/tests/
  cassettes/
    list-stories.json
    search-python.json
    get-user-dang.json
```

Each cassette is a JSON array of request/response pairs:
```json
[
  {
    "method": "GET",
    "url": "https://hacker-news.firebaseio.com/v0/topstories.json",
    "status": 200,
    "headers": { "content-type": "application/json" },
    "body": [41234567, 41234568, 41234569]
  }
]
```

### When to Use msw Cassettes vs Unit Mocks

Same guidance as Python VCR vs unit mocks:

- **msw cassettes**: Complex response parsing, RPC protocols (batchexecute), multi-step API flows
  where you want realistic response shapes
- **Unit mocks** (`vi.fn()` / `vi.mock()`): Simple JSON APIs, testing error handling paths, testing
  retry logic, testing edge cases that are hard to capture from live traffic

---

## 5. `_resolve_cli` Pattern in Node

### TypeScript Implementation

```typescript
// tests/helpers/resolve-cli.ts
import { which } from 'which';
import { resolve } from 'node:path';

interface ResolvedCli {
  /** The binary to execute (e.g., path to cli-web-hackernews, or "npx") */
  bin: string;
  /** Arguments to prepend before user args (empty for direct binary, or ["tsx", "src/cli.ts"]) */
  prefixArgs: string[];
}

/**
 * Resolve a CLI binary for subprocess tests.
 *
 * 1. If CLI_WEB_FORCE_INSTALLED is set, require the binary on PATH (CI mode).
 * 2. Otherwise, try `which` to find an installed binary.
 * 3. Fall back to running the source via `tsx` (dev mode).
 *
 * This is the TypeScript equivalent of the Python _resolve_cli() pattern.
 */
export async function resolveCli(name: string): Promise<ResolvedCli> {
  const forceInstalled = process.env.CLI_WEB_FORCE_INSTALLED?.trim() === '1';

  // Try to find installed binary
  try {
    const binPath = await which(name);
    console.log(`[resolveCli] Using installed command: ${binPath}`);
    return { bin: binPath, prefixArgs: [] };
  } catch {
    // Not found on PATH
  }

  if (forceInstalled) {
    throw new Error(
      `${name} not found in PATH. Install with: npm install -g . ` +
      '(CLI_WEB_FORCE_INSTALLED=1 requires the binary to be installed)'
    );
  }

  // Dev fallback: run source directly via tsx
  const appName = name.replace('cli-web-', '');
  const entryPoint = resolve(import.meta.dirname, '..', '..', `${appName}-cli.ts`);
  console.log(`[resolveCli] Falling back to: npx tsx ${entryPoint}`);
  return { bin: 'npx', prefixArgs: ['tsx', entryPoint] };
}
```

### Usage in Tests

```typescript
import { resolveCli } from './helpers/resolve-cli.js';
import { execa } from 'execa';

let cli: Awaited<ReturnType<typeof resolveCli>>;

beforeAll(async () => {
  cli = await resolveCli('cli-web-hackernews');
});

async function run(...args: string[]) {
  return execa(cli.bin, [...cli.prefixArgs, ...args], {
    timeout: 30_000,
    reject: false,
  });
}
```

### Key Differences from Python

| Python | TypeScript |
|---|---|
| `shutil.which(name)` | `which(name)` from `which` npm package |
| `sys.executable` + `-m cli_web.<app>` | `npx tsx src/<app>-cli.ts` |
| Returns `list[str]` (command segments) | Returns `{ bin, prefixArgs }` object |
| `subprocess.run(cmd, ...)` | `execa(bin, [...prefixArgs, ...args])` |
| `encoding="utf-8", errors="replace"` | execa defaults to utf-8; set `encoding: 'utf-8'` explicitly |

---

## 6. Testing Skill Draft for TypeScript CLIs

### Skill Metadata

```yaml
name: testing-ts
description: >
  Write and document tests for TypeScript cli-web-* CLIs. Covers the full testing
  lifecycle: test implementation (unit + E2E + subprocess) and test documentation
  (TEST.md plan + results).
  TRIGGER when: "write tests for cli-web-*", "test the CLI", "start Phase 3",
  after methodology-ts skill completes implementation.
version: 0.1.0
```

### Prerequisites (Hard Gate)

- Implementation is complete (all core modules + commands exist)
- `npm install` succeeds and `cli-web-<app>` is available (either via `npm link` or in `node_modules/.bin/`)
- `<APP>.md` exists with API map and auth scheme

### Test File Layout

```
cli_web/<app>/
  tests/
    helpers/
      resolve-cli.ts          # _resolve_cli equivalent
      record-cassettes.ts     # msw recording/replay helpers
    cassettes/                 # msw cassette JSON files
    fixtures/                  # HTML fixtures for scraper tests
    test-core.test.ts          # Unit tests (mocked HTTP)
    test-e2e.test.ts           # Live E2E tests
    test-subprocess.test.ts    # CLI subprocess tests via execa
    test-integration.test.ts   # msw cassette-based integration tests (optional)
    setup.ts                   # Global test setup (vitest.setup.ts)
  vitest.config.ts             # Test configuration
```

### Vitest Configuration

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'tests/**'],
    },
  },
});
```

### Testing Layer Strategy

Same three-layer approach as Python, plus optional integration layer:

| Layer | File | Purpose | Run Command |
|---|---|---|---|
| Unit | `test-core.test.ts` | Core functions with mocked HTTP (vi.mock/vi.fn). No network. Fast. | `vitest run tests/test-core.test.ts` |
| E2E live | `test-e2e.test.ts` | Real API calls. Require auth -- FAIL (not skip) without it. | `vitest run tests/test-e2e.test.ts` |
| Subprocess | `test-subprocess.test.ts` | Installed `cli-web-<app>` via `resolveCli()`. Full end-to-end. | `vitest run tests/test-subprocess.test.ts` |
| Integration (msw) | `test-integration.test.ts` | Recorded HTTP cassettes via msw. Reproducible, no network. | `vitest run tests/test-integration.test.ts` |

### Testing Rules (TypeScript Adaptations)

1. **Unit tests**: Use `vi.mock()` for module-level mocking, `vi.fn()` for function mocks,
   `vi.stubGlobal('fetch', mockFetch)` for HTTP mocking. Real CSS class names in HTML fixtures.

2. **E2E**: Require auth via `expect.fail()` in `beforeAll` if auth is missing. Verify response
   body fields, not just status codes.

3. **Subprocess**: Use `resolveCli('cli-web-<app>')` -- see `helpers/resolve-cli.ts`. Never
   hardcode paths. Use `execa` with `timeout: 30_000` and `reject: false`.

4. **HTML scraper assertions**: Check actual fields (name, id, price), not just
   `Array.isArray(results)`.

5. **Exception testing**: Verify typed exceptions are thrown:
   ```typescript
   await expect(client.getItem(999)).rejects.toThrow(NotFoundError);
   ```

6. **JSON output sanity**: Every `--json` output must be checked for protocol leaks:
   ```typescript
   expect(result.stdout).not.toContain('wrb.fr');
   expect(result.stdout).not.toContain('af.httprm');
   ```

7. **Round-trip requirement**: Every E2E suite must include a list-then-get-by-ID round-trip
   verifying field consistency between the list view and the detail view.

### Parallel Test Dispatch

The testing skill dispatches `test-core.test.ts` and `test-e2e.test.ts` as parallel subagents
(same as Python). In Vitest, this happens naturally since Vitest runs test files in parallel
by default.

### Running Tests

```bash
# Full suite
npx vitest run

# Unit tests only
npx vitest run tests/test-core.test.ts

# E2E tests only
npx vitest run tests/test-e2e.test.ts

# Subprocess tests (CI mode)
CLI_WEB_FORCE_INSTALLED=1 npx vitest run tests/test-subprocess.test.ts

# Record msw cassettes
CLI_WEB_MSW_RECORD=1 npx vitest run tests/test-integration.test.ts

# Watch mode during development
npx vitest watch
```

### TEST.md Generation

Same structure as Python -- the skill writes TEST.md alongside the tests:

1. **Part 1 (written during test authoring)**: Test inventory, unit test plan, E2E test plan,
   workflow scenarios
2. **Part 2 (appended after tests pass)**: Full `vitest run --reporter=verbose` output, summary
   (total tests, pass rate, date), any gaps with explanation

### Phase Completion

When all tests pass:
```bash
node scripts/phase-state.js complete <app> --phase testing
```

Then invoke the `standards-ts` skill.

---

## Appendix: Package Dependencies for Testing

```json
{
  "devDependencies": {
    "vitest": "^3.0.0",
    "@vitest/coverage-v8": "^3.0.0",
    "msw": "^2.0.0",
    "execa": "^9.0.0",
    "which": "^4.0.0"
  }
}
```
