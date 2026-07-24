# studyweb-lmstudio — Improvements toward production

The plugin is a clean thin client; most production risk lives in the backend
(see `../studyweb/improvements.md`). What follows is what the plugin itself
needs before publishing to the LM Studio Hub.

## P0 — Correctness

### 1. Single-source the tool definitions
The tool names/descriptions/parameters here are the third hand-maintained copy
(Python `studyweb/lms.py`, this plugin, and the Obsidian plugin). They have
already drifted: `collect_rag` here advertises `max ≤ 10` but falls back to the
shared `maxResults` config (max 15), and description texts differ between the
copies. The backend already exposes `GET /tool-schema` — either build the tools
dynamically from it at provider init, or add a small codegen/check script so a
description change in one place can't silently diverge.

### 2. Respect cancellation
Tool `implementation` callbacks receive an options object with an
`AbortSignal` from the SDK, which is ignored (`toolsProvider.ts:60,101,137,172`).
When the user stops generation, the backend call keeps running for up to the
full 90 s. Pass that signal into `callBackend` (compose it with the timeout via
`AbortSignal.any`) so aborts propagate.

### 3. Fail fast on a dead backend
Misconfiguration currently surfaces only when the model makes its first tool
call, as an error string the model has to relay. In `toolsProvider()` do a
quick `GET /health` (short timeout) and, on failure, surface a clear status/
warning to the user immediately — the "is `studyweb serve` running?" question
should be answered at plugin load, not mid-chat.

## P1 — Robustness & UX

### 4. Typed responses instead of `any`
`callBackend` returns `Promise<any>` and every mapper does `r.title`, `r.url`
untyped (`toolsProvider.ts:74-79` etc.). Define interfaces for the
`/search`, `/extract`, `/rag` response shapes (they're stable — the backend is
Tavily-compatible) so `strict` mode actually protects the mapping code.

### 5. Make the timeout configurable
90 s is hardcoded in `callBackend`. An advanced `/rag` with crawling can
legitimately exceed it; a snippet-only search should fail much sooner. Add a
`requestTimeout` config field, and consider a shorter default for
`search_depth: "basic"`.

### 6. `open_url` truncation without recourse
`toolsProvider.ts:153` hard-slices content at 6 000 chars with no indication
that content was cut and no way to get the rest. Append a
`"...[truncated, N chars total]"` marker and add optional `start`/`offset`
parameters so the model can page through long documents.

### 7. Report tool status
The SDK supports per-call status updates (`status(...)`/`warn(...)` on the
second implementation argument). Emitting "searching…", "fetched 6 pages,
ranking…" makes long advanced searches feel alive in the LM Studio UI instead
of frozen.

## P2 — Project hygiene

- **No LICENSE file** — package.json says MIT but the file is missing; required
  before publishing. `author` is empty too.
- **Not a git repo** — the other two projects at least have history/ignore
  rules pending; `git init` + a first commit before iterating further.
- **No tests** — `callBackend` (timeout, non-2xx, abort composition) and the
  response mappers are trivially unit-testable with a mocked `fetch`. Even a
  handful of tests protects the only real logic in the plugin.
- **No lint/format config** — add ruff-equivalent for TS: `eslint` +
  `prettier` (or biome) with a CI step, matching the strict tsconfig already
  in place.
- **README** — document the config fields (URL, API key, depth, max results)
  and the `lms dev --install` flow next to a troubleshooting section (port
  mismatch, backend down) since those are the only two failure modes users
  will actually hit.
