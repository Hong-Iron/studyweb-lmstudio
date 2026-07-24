# studyweb-lmstudio

An **LM Studio Tools Provider plugin** that gives any model loaded in the
LM Studio GUI live web tools — `web_search`, `open_url`, and `collect_rag` —
powered by the [`studyweb`](../studyweb) backend.

Ask a local model *"compare Galaxy Tab S11 prices on Danawa and Samsung"* and it
will search the web, read the pages, and answer with sources — all locally.

## How it works

```
LM Studio model ──tool call──▶ this plugin (node) ──HTTP──▶ studyweb backend ──▶ the web
```

The plugin is a thin client: all search/extraction/ranking/RAG work happens in
the `studyweb` HTTP server, so the plugin stays tiny and the port/host is just a
setting (no code edits to point it somewhere else).

## Prerequisites

1. **Run the studyweb backend** (from the `studyweb` project):
   ```bash
   pip install /path/to/studyweb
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

## Configuration (per-chat, in the LM Studio GUI)

| Setting | Default | Notes |
|---|---|---|
| studyweb backend URL | `http://localhost:8787` | Change host/port here — no code edits |
| Default max results | `5` | Sources per `web_search` |
| Search depth | `advanced` | `advanced` reads & ranks pages; `basic` = snippets |
| Request timeout (seconds) | `90` | Max wait per backend call; raise for deep RAG/crawl |
| studyweb API key | *(empty)* | Only if the backend uses `STUDYWEB_API_KEY` |

## Tools provided

- **`web_search(query, max_results?, include_domains?)`** — sources + a
  source-grounded answer. `include_domains` targets sites, e.g. `["danawa.com"]`.
- **`site_search(site, query, max_results?)`** — search *within* one site via
  its own search page (no external engine), e.g. `danawa.com`, `amazon.com`.
- **`open_url(url)`** — cleaned main text (Markdown) of one page.
- **`collect_rag(query, max_results?)`** — RAG-ready chunks with metadata.

On load the plugin pings `GET /health` on the backend and logs a warning if it
is unreachable, so a wrong URL / stopped server shows up before the first tool
call. Tool calls honour cancellation: stopping generation aborts the in-flight
backend request.

## Troubleshooting

- **"Error reaching the studyweb backend…"** — the backend isn't running or the
  URL is wrong. Start it with `studyweb serve --port 8787` and check the
  *studyweb backend URL* setting matches the host/port.
- **Tool calls time out** — deep `collect_rag` with crawling can exceed the
  default 90 s. Raise *Request timeout* in the plugin settings.

## Publish

```bash
# set `owner` in manifest.json to your LM Studio Hub username first
lms push
```

## License

MIT
