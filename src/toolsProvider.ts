import { tool, Tool, ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";

/* --- backend response shapes (the studyweb HTTP API is Tavily-compatible) --- */

interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  score?: number;
}
interface SearchResponse {
  answer?: string;
  results?: SearchResultItem[];
}
interface UrlSuggestion {
  title: string;
  url: string;
}
interface ExtractResultItem {
  url: string;
  title: string;
  content: string;
  recovered_from?: string; // set when the backend recovered a failed/404 URL
  note?: string;
}
interface FailedResultItem {
  url: string;
  error: string;
  suggestions?: UrlSuggestion[];
  note?: string;
}
interface ExtractResponse {
  results?: ExtractResultItem[];
  failed_results?: FailedResultItem[];
}
interface RagChunk {
  text: string;
  metadata?: { source_url?: string };
}
interface RagResponse {
  n_documents?: number;
  n_chunks?: number;
  chunks?: RagChunk[];
}
interface ExtractDataResponse {
  url: string;
  method: string;
  rendered: boolean;
  data: unknown;
  warnings: string[];
}

/**
 * POST JSON to the studyweb backend. Aborts on either the caller's signal
 * (user cancelled generation) or the configured timeout, whichever fires first.
 */
async function callBackend<T>(
  base: string,
  path: string,
  body: unknown,
  apiKey: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const timer = AbortSignal.timeout(timeoutMs);
  // Compose the caller's cancellation with our timeout.
  const composed = signal ? AbortSignal.any([signal, timer]) : timer;
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: composed,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/** Slice long content and, when truncated, tell the model how much was cut. */
function clip(text: string, limit: number): string {
  const s = text ?? "";
  if (s.length <= limit) return s;
  return s.slice(0, limit) + `\n\n…[truncated, ${s.length} chars total]`;
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const cfg = ctl.getPluginConfig(configSchematics);
  const base = cfg.get("studywebUrl").replace(/\/+$/, "");
  const apiKey = cfg.get("apiKey");
  const defaultMax = cfg.get("maxResults");
  const depth = cfg.get("searchDepth");
  const timeoutMs = Math.max(5, cfg.get("requestTimeout")) * 1000;

  // Fail fast if the backend is unreachable, so the user learns at load time
  // rather than mid-conversation on the first tool call.
  try {
    const health = AbortSignal.timeout(4000);
    const res = await fetch(`${base}/health`, { signal: health });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[studyweb] backend health check failed at ${base}/health: ${msg}. ` +
        `Tools will still register, but calls will fail until \`studyweb serve\` is reachable.`,
    );
  }

  const unreachable = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    return (
      `Error reaching the studyweb backend at ${base}: ${msg}. ` +
      `Make sure \`studyweb serve\` is running and the URL in this plugin's ` +
      `settings is correct.`
    );
  };

  const tools: Tool[] = [];

  tools.push(
    tool({
      name: "web_search",
      description:
        "Search the live internet and return relevant sources plus a short, " +
        "locally-extracted, source-grounded answer. Use this for current facts, " +
        "prices, data, or anything you are unsure about. `include_domains` " +
        'restricts results to specific sites, e.g. ["danawa.com"]. Always cite ' +
        "the source URLs you rely on.",
      parameters: {
        query: z.string(),
        max_results: z.number().int().min(1).max(15).optional(),
        include_domains: z.array(z.string()).optional(),
      },
      implementation: async ({ query, max_results, include_domains }, ctx) => {
        try {
          ctx.status(`Searching the web for "${query}"…`);
          const data = await callBackend<SearchResponse>(
            base,
            "/search",
            {
              query,
              max_results: max_results ?? defaultMax,
              search_depth: depth,
              include_answer: true,
              ...(include_domains ? { include_domains } : {}),
            },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          const results = (data.results ?? []).map((r) => ({
            title: r.title,
            url: r.url,
            content: r.content,
            score: r.score,
          }));
          ctx.status(`Found ${results.length} source(s).`);
          return JSON.stringify({ answer: data.answer ?? "", results });
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  tools.push(
    tool({
      name: "site_search",
      description:
        "Search WITHIN a specific website via its own search page — no external " +
        "search engine, fully local (and never rate-limited). Best for shopping/" +
        "price or reference sites, e.g. danawa.com, coupang.com, amazon.com, " +
        "github.com. Returns on-site result links; follow up with open_url.",
      parameters: {
        site: z.string(),
        query: z.string(),
        max_results: z.number().int().min(1).max(15).optional(),
      },
      implementation: async ({ site, query, max_results }, ctx) => {
        try {
          ctx.status(`Searching ${site} for "${query}"…`);
          const data = await callBackend<SearchResponse>(
            base,
            "/search",
            {
              query,
              site,
              max_results: max_results ?? defaultMax,
              search_depth: depth,
              include_answer: true,
            },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          const results = (data.results ?? []).map((r) => ({
            title: r.title,
            url: r.url,
            content: r.content,
            score: r.score,
          }));
          ctx.status(`Found ${results.length} result(s) on ${site}.`);
          return JSON.stringify({ answer: data.answer ?? "", results });
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  tools.push(
    tool({
      name: "open_url",
      description:
        "Fetch one web page and return its cleaned main text as Markdown. Use " +
        "after web_search to read a promising source in full, or when the user " +
        "gives you a specific URL to read. Do NOT invent URLs — if you are not " +
        "sure a URL exists, search for it first. If the URL is wrong/404, the " +
        "tool tries to recover the intended page (see recovered_from) or returns " +
        "suggestions to retry.",
      parameters: { url: z.string() },
      implementation: async ({ url }, ctx) => {
        try {
          ctx.status(`Fetching ${url}…`);
          const data = await callBackend<ExtractResponse>(
            base,
            "/extract",
            { urls: [url], include_raw_content: false },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          const r = (data.results ?? [])[0];
          if (!r) {
            const f = (data.failed_results ?? [])[0];
            if (f?.suggestions?.length) {
              return JSON.stringify({
                error: `Could not open ${url}.`,
                suggestions: f.suggestions,
                note: f.note ?? "Call open_url on one of these real URLs instead.",
              });
            }
            return `Could not read ${url}: ${f?.error ?? "unknown error"}`;
          }
          const out: Record<string, unknown> = {
            url: r.url,
            title: r.title,
            content: clip(r.content ?? "", 6000),
          };
          if (r.recovered_from) {
            out.recovered_from = r.recovered_from;
            out.note = r.note ??
              "The requested URL failed; this is the closest real page found on the same site.";
            ctx.status(`Recovered a valid page: ${r.url}`);
          }
          return JSON.stringify(out);
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  tools.push(
    tool({
      name: "collect_rag",
      description:
        "Search and crawl the web on a topic and return cleaned, RAG-ready text " +
        "chunks with metadata — useful for building a study dataset.",
      parameters: {
        query: z.string(),
        max_results: z.number().int().min(1).max(15).optional(),
      },
      implementation: async ({ query, max_results }, ctx) => {
        try {
          ctx.status(`Collecting RAG chunks for "${query}"…`);
          const data = await callBackend<RagResponse>(
            base,
            "/rag",
            { query, max_results: max_results ?? defaultMax },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          const sample = (data.chunks ?? []).slice(0, 5).map((c) => ({
            source_url: c.metadata?.source_url,
            text: (c.text ?? "").slice(0, 300),
          }));
          return JSON.stringify({
            n_documents: data.n_documents,
            n_chunks: data.n_chunks,
            sample_chunks: sample,
          });
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  tools.push(
    tool({
      name: "extract_data",
      description:
        "Extract STRUCTURED data (e.g. product name, price, specs, an options " +
        "list) from any web page as JSON. Reads standard product markup when " +
        "present, otherwise reads the page content to pull the requested " +
        "`fields`. Falls back to a headless browser for JavaScript-rendered " +
        "pages. Use this when the user wants specific structured facts from a " +
        "URL rather than the raw page text.",
      parameters: {
        url: z.string(),
        fields: z.array(z.string()).optional(),
        render: z.enum(["auto", "always", "never"]).optional(),
      },
      implementation: async ({ url, fields, render }, ctx) => {
        try {
          ctx.status(`Extracting structured data from ${url}…`);
          const data = await callBackend<ExtractDataResponse>(
            base,
            "/extract-data",
            { url, ...(fields ? { fields } : {}), render: render ?? "auto" },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          if (data.rendered) ctx.status("Rendered with a headless browser.");
          return JSON.stringify({
            method: data.method,
            data: data.data,
            warnings: data.warnings,
          });
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  return tools;
}
