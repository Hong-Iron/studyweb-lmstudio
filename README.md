# studyweb-lmstudio

An **LM Studio Tools Provider plugin** that gives any model loaded in the
LM Studio GUI live web tools — `web_search`, `site_search`, `find_prices`,
`open_url`, `collect_rag`, `extract_data` — powered by the
[`studyweb`](https://github.com/Hong-Iron/studyWeb) backend, plus an
**`ask_expert`** hand-off that lets your local model call an **external API**
(Claude, OpenAI, NVIDIA NIM…) for the questions it can't do well alone.

Ask a local model *"compare Galaxy Tab S11 prices on Danawa and Samsung"* and it
will search the web, read the pages, and answer with sources — all locally.

## How it works

```
LM Studio model ──tool call──▶ this plugin (node) ──HTTP──▶ studyweb backend ──▶ the web
                                                                  │
                                                    ask_expert ────┴──▶ Claude · OpenAI · NIM
                                                                        (keys live server-side)
```

The plugin is a thin client: all search/extraction/ranking/RAG work happens in
the `studyweb` HTTP server, so the plugin stays tiny and the port/host is just a
setting (no code edits to point it somewhere else).

**The chat model is always LM Studio's own** — that's what LM Studio runs. What
the external-provider settings change is which model the *backend* uses when a
tool needs one: the `ask_expert` hand-off, and optionally `extract_data`.

## Prerequisites

1. **Run the [studyweb](https://github.com/Hong-Iron/studyWeb) backend** — this
   plugin does nothing without it:
   ```bash
   pipx install "git+https://github.com/Hong-Iron/studyWeb"
   studyweb serve --port 8787        # keep this running
   ```
2. **LM Studio** with a **tool-capable model** loaded (e.g. a Gemma/Qwen/Llama
   instruct model). Enable tool use in the chat.

## Install

```bash
cd studyweb-lmstudio
npm install
lms dev              # dev mode (hot reload), or:
lms dev --install    # install into LM Studio permanently
```

The plugin then appears in LM Studio's **Program → Plugins** list. Enable it for
a chat and the model can call the tools.

## Set the system prompt (do this — it is most of the quality)

A plugin can register tools; it cannot set your system prompt. Paste one in
yourself, or a 30B will call `web_search` for a price question, put `site:` in a
query, and report a number no tool returned.

```bash
curl -s localhost:8787/tool-schema | python -c "import json,sys; print(json.load(sys.stdin)['system_prompt'])"
```

Paste that into LM Studio's **System Prompt** box — per chat, or on the model so
every chat gets it. It is the prompt `studyweb`'s own agent runs with, and it is
written for exactly this case: a 30–80B local that loses the middle of long
prose, inverts a bare "never do X", and defaults to `web_search` whenever the
routing is ambiguous. The same text is in
[`docs/system-prompt.md`](https://github.com/Hong-Iron/studyWeb/blob/main/docs/system-prompt.md)
if you would rather copy it out of a file.

Then append this — two tools only this plugin adds, so the backend's prompt does
not mention them:

```text
TWO MORE TOOLS (LM Studio plugin only)
  a tool keeps failing and you are about to
  tell the user something is broken           -> studyweb_status() first
  your own attempt with the tools above has
  genuinely failed                            -> ask_expert(question)
studyweb_status() reports whether the backend and each model provider is
reachable, and what has been spent.
ask_expert(question) hands the question to an external model that researches it
with these same tools. It is slow and it costs money. It is a last resort, not
a shortcut past a tool you have not tried yet.
```

## Configuration (per-chat, in the LM Studio GUI)

| Setting | Default | Notes |
|---|---|---|
| studyweb backend URL | `http://localhost:8787` | Change host/port here — no code edits |
| Default max results | `5` | Sources per `web_search` |
| Search depth | `advanced` | `advanced` reads & ranks pages; `basic` = snippets |
| Request timeout (seconds) | `90` | Max wait per backend call; raise for deep RAG/crawl |
| studyweb API key | *(empty)* | Only if the backend uses `STUDYWEB_API_KEY` |
| **External model provider** | `auto` | Which API `ask_expert` uses: OpenAI, Claude, NVIDIA NIM, Claude Code CLI, a custom endpoint, local LM Studio, or the backend's default |
| **External model** | *(empty)* | Model id for that provider, e.g. `claude-opus-5` |
| **Enable ask_expert tool** | on | Register the hand-off tool at all |
| **ask_expert tool rounds** | `4` | Web-tool rounds the external model may take |
| **Use the external model for extract_data** | off | Structured extraction via the external provider instead of the backend default |
| **Report token usage and cost** | on | Tokens + USD per external call, and a running total for the chat |

## Using an external API

API keys are **never stored in this plugin**. They live in the environment of
`studyweb serve`, which makes the calls on your behalf:

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # and/or OPENAI_API_KEY, NVIDIA_API_KEY
studyweb serve --port 8787
```

Then pick *External model provider* in the plugin settings. On load, the plugin
probes that provider and logs what it found:

```
[studyweb] external model: Claude (Anthropic API) — connected (claude-opus-5)
[studyweb] external model: OpenAI — no API key … ask_expert will return this as
           an error until it's fixed.
```

So a missing key shows up when you enable the plugin, not halfway through an
answer. If the provider is broken at call time, `ask_expert` returns the reason
and tells the local model to fall back to its own web tools rather than failing
the whole turn.

## Tools provided

- **`web_search(query, max_results?, include_domains?)`** — sources + a
  source-grounded answer. `include_domains` targets sites, e.g. `["danawa.com"]`.
- **`site_search(site, query, max_results?)`** — search *within* one site via
  its own search page (no external engine), e.g. `danawa.com`, `amazon.com`.
- **`find_prices(query, sites?, per_site?)`** — what a product costs across
  several shopping sites at once, cheapest first with min/median/max. Each price
  is read off the seller's own page, so it is exact and carries its source URL.
  Sites that couldn't be read are surfaced as warnings in the chat and kept in
  the result, so a partial check can't be reported as a complete one.
- **`open_url(url)`** — cleaned main text (Markdown) of one page.
- **`collect_rag(query, max_results?)`** — RAG-ready chunks with metadata.
- **`extract_data(url, fields?, render?)`** — structured JSON (name, price,
  specs…) from any page; headless-browser fallback for JS-rendered pages.
- **`ask_expert(question, context?)`** — hands a hard question to the external
  model, which researches it with the same web tools and returns a finished,
  source-cited answer. Slower and costs money on a paid provider, so the tool
  description tells the model to use it only when its own attempt won't do.
- **`studyweb_status()`** — "are my tools actually working?" Reports the backend
  version, every provider's connection state in plain language, and what the
  external models have cost (this chat / backend session / all time).

On load the plugin pings `GET /health` on the backend and logs a warning if it
is unreachable, so a wrong URL / stopped server shows up before the first tool
call. Tool calls honour cancellation: stopping generation aborts the in-flight
backend request.

With *Report token usage and cost* on, each external call shows its receipt in
the tool status line:

```
anthropic/claude-opus-5 · 12,481 in · 302 out · 12,783 tok · $0.0699 · 8.4s · 3 calls
— this chat: 2 call(s) · 19,204 tokens · $0.1043
```

A model with no known price reports tokens and `cost unknown` rather than
inventing a figure; fix it with `studyweb pricing --write` on the backend.

## Troubleshooting

- **"Error reaching the studyweb backend…"** — the backend isn't running or the
  URL is wrong. Start it with `studyweb serve --port 8787` and check the
  *studyweb backend URL* setting matches the host/port. Ask the model to run
  `studyweb_status` for a full read-out.
- **Tool calls time out** — deep `collect_rag` with crawling can exceed the
  default 90 s. Raise *Request timeout* in the plugin settings. `ask_expert`
  gets its own floor of 240 s, since it does several web rounds.
- **`ask_expert` says "no API key"** — set the provider's key in the environment
  of `studyweb serve` (not here) and restart it: `studyweb providers` on the
  backend shows what it can see.
- **The model never calls `ask_expert`** — small models under-use it. Ask
  explicitly ("ask the expert about…"), or turn it off if you'd rather keep
  everything local and free.

## Publish

```bash
# set `owner` in manifest.json to your LM Studio Hub username first
lms push
```

## Part of the studyweb suite

A local, free, private stack for web search + crawl + RAG — a self-hosted
alternative to hosted search APIs. Three separately-published projects:

| Project | What it is |
|---|---|
| [**studyweb**](https://github.com/Hong-Iron/studyWeb) | The Python engine: search, crawl, clean, RAG chunking, multi-site price lookup, a multi-provider model layer with usage/cost accounting, a CLI, and a Tavily-compatible HTTP API. **Required by this plugin.** |
| **studyweb-lmstudio** | This plugin. |
| [**studyweb-obsidian**](https://github.com/Hong-Iron/studyweb-obsidian) | An Obsidian plugin — a right-pane chat with a local *or* cloud model and the same web tools, connection status lights, per-answer token/cost usage, and one-click "save research to note". |

Two of the backend's documents are written for the *model*, and both are worth
having in front of a small one that keeps misusing the tools:

- [`docs/system-prompt.md`](https://github.com/Hong-Iron/studyWeb/blob/main/docs/system-prompt.md)
  — paste the block straight into LM Studio's **System Prompt** box (per chat,
  or on the model itself). It is what `studyweb`'s own agent runs with, plus a
  paragraph for the two tools only this plugin adds.
- [`docs/llm-guide.md`](https://github.com/Hong-Iron/studyWeb/blob/main/docs/llm-guide.md)
  — the long version with worked examples: which tool answers which question,
  why `site:` operators must never appear in a query, and how to read a price
  result's `method` and `misses`.

## License

MIT
