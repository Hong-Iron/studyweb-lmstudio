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
  usage?: UsageReport;
}

interface PriceQuote {
  site: string;
  title: string;
  url: string;
  price: number | null;
  currency: string;
  method: string;
}

interface PricesResponse {
  query: string;
  quotes: PriceQuote[];
  // null when nothing could be priced — an absent price, not a zero one.
  summary: {
    count: number; currency: string; min: number; max: number; median: number;
    cheapest_url: string; by_site: Record<string, number>;
  } | null;
  misses: { site: string; reason: string }[];
  response_time: number;
}

/* --------------- model providers (external APIs, via the backend) --------- */

/** What one model call consumed. `cost_usd` is null when the model has no
 * known price — tokens are still exact. */
interface UsageReport {
  provider: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cached_tokens: number;
  requests: number;
  latency_ms: number;
  cost_usd: number | null;
}

interface AgentResponse {
  final: string;
  steps: number;
  provider: string;
  model: string;
  usage: UsageReport;
  trace?: Array<{ tool: string; args: unknown; secs: number; error?: string }>;
  error?: { error: string; kind: string; status: number; provider: string };
}

/** One provider's live connection state, as reported by GET /providers?probe=1. */
interface ProviderStatus {
  provider: string;
  label: string;
  status: string;   // ok | no_key | no_model | unauthorized | rate_limit | unreachable | not_installed | error
  detail: string;
  models: string[];
  model: string;
  local: boolean;
  has_key: boolean;
  key_env: string;   // the env var `studyweb serve` reads for this provider
  latency_ms: number;
}

interface ProvidersResponse {
  providers: ProviderStatus[];
  default: string;
  probed: boolean;
}

interface UsageBucket {
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  unpriced_requests: number;
}

interface UsageSummary {
  session: UsageBucket;
  today: UsageBucket;
  total: UsageBucket;
  providers: Record<string, UsageBucket>;
  storage?: string | null;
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

/** GET JSON from the studyweb backend (status and usage endpoints). */
async function getBackend<T>(
  base: string,
  path: string,
  apiKey: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const timer = AbortSignal.timeout(timeoutMs);
  const composed = signal ? AbortSignal.any([signal, timer]) : timer;
  const res = await fetch(`${base}${path}`, { headers, signal: composed });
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

/* ------------------------------------------------------------------- usage */

function fmtCost(cost: number | null | undefined): string {
  if (cost === null || cost === undefined) return "cost unknown";
  if (cost === 0) return "free";
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(2)}`;
}

/** The one-line receipt shown in the tool's status area. */
function fmtUsage(u: UsageReport | undefined): string {
  if (!u) return "";
  const parts = [
    `${u.prompt_tokens.toLocaleString()} in`,
    `${u.completion_tokens.toLocaleString()} out`,
    `${u.total_tokens.toLocaleString()} tok`,
    fmtCost(u.cost_usd),
  ];
  if (u.latency_ms) parts.push(`${(u.latency_ms / 1000).toFixed(1)}s`);
  if (u.requests > 1) parts.push(`${u.requests} calls`);
  return parts.join(" · ");
}

/** Human-readable meaning for each connection state, so a failure says what to
 * fix rather than just that it broke. */
function explainStatus(s: ProviderStatus, base: string): string {
  switch (s.status) {
    case "ok":
      return `connected${s.model ? ` (${s.model})` : ""}`;
    case "no_key":
      return `no API key — set ${s.key_env || "its key"} in the environment of ` +
        "`studyweb serve` and restart it";
    case "no_model":
      return "reachable, but no model is loaded/selected";
    case "unauthorized":
      return `API key rejected — ${s.detail}`;
    case "rate_limit":
      return "rate-limited or out of quota right now";
    case "unreachable":
      return `not reachable — ${s.detail}`;
    case "not_installed":
      return `not installed — ${s.detail}`;
    default:
      return `error — ${s.detail || `see ${base}/providers?probe=1`}`;
  }
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const cfg = ctl.getPluginConfig(configSchematics);
  const base = cfg.get("studywebUrl").replace(/\/+$/, "");
  const apiKey = cfg.get("apiKey");
  const defaultMax = cfg.get("maxResults");
  const depth = cfg.get("searchDepth");
  const timeoutMs = Math.max(5, cfg.get("requestTimeout")) * 1000;

  // External model settings. "auto" defers to the backend's own default.
  const providerChoice = cfg.get("modelProvider");
  const provider = providerChoice === "auto" ? undefined : providerChoice;
  const modelName = cfg.get("modelName").trim();
  const enableExpert = cfg.get("enableExpert");
  const expertMaxSteps = cfg.get("expertMaxSteps");
  const cloudExtract = cfg.get("cloudExtract");
  const showUsage = cfg.get("showUsage");
  // Researching with an external model takes several web rounds — give it far
  // more room than a single search call.
  const expertTimeoutMs = Math.max(timeoutMs, 240_000);

  // What this chat has spent through the external provider.
  const spent = { requests: 0, tokens: 0, cost: 0, unpriced: 0 };
  const spentLine = () =>
    `this chat: ${spent.requests} call(s) · ${spent.tokens.toLocaleString()} tokens · ` +
    (spent.unpriced && !spent.cost ? "cost unknown" : fmtCost(spent.cost)) +
    (spent.unpriced ? ` (+${spent.unpriced} unpriced)` : "");
  const bank = (u: UsageReport | undefined) => {
    if (!u) return;
    spent.requests += u.requests || 0;
    spent.tokens += u.total_tokens || 0;
    if (u.cost_usd === null || u.cost_usd === undefined) spent.unpriced += u.requests || 1;
    else spent.cost += u.cost_usd;
  };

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

  // Check the external provider too — a missing API key should surface now,
  // not when the model first reaches for ask_expert mid-answer.
  if (enableExpert || cloudExtract) {
    try {
      const q = provider ? `?probe=1&provider=${encodeURIComponent(provider)}` : "?probe=1&only_configured=1";
      const data = await getBackend<ProvidersResponse>(base, `/providers${q}`, apiKey, 12_000);
      const rows = data.providers ?? [];
      const chosen = provider ? rows[0] : rows.find((r) => r.provider === data.default);
      if (chosen) {
        const line = `[studyweb] external model: ${chosen.label} — ${explainStatus(chosen, base)}`;
        if (chosen.status === "ok") console.info(line);
        else console.warn(`${line}. ask_expert will return this as an error until it's fixed.`);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[studyweb] could not read provider status from ${base}/providers: ${msg}`);
    }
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
            {
              url,
              ...(fields ? { fields } : {}),
              render: render ?? "auto",
              // Only override the backend's default model when asked to.
              ...(cloudExtract && provider ? { provider } : {}),
            },
            apiKey,
            cloudExtract ? expertTimeoutMs : timeoutMs,
            ctx.signal,
          );
          if (data.rendered) ctx.status("Rendered with a headless browser.");
          if (data.usage) {
            bank(data.usage);
            if (showUsage) {
              ctx.status(`${data.usage.provider}/${data.usage.model} · ` +
                `${fmtUsage(data.usage)} — ${spentLine()}`);
            }
          }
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

  tools.push(
    tool({
      name: "find_prices",
      description:
        "Look up what a product costs across several shopping sites at once and " +
        "return every price found, cheapest first, with min/median/max. USE THIS " +
        "FOR ANY 'how much does X cost' QUESTION — do NOT use web_search with " +
        "site: operators, which returns snippets rather than prices. Each price " +
        "is read from the seller's own page, so it is exact and carries its " +
        "source URL. Sites that could not be read come back in `misses`: report " +
        "those honestly, and never present the remaining prices as if the whole " +
        "market had been checked. `summary: null` means no price was found, not " +
        "that the item is free.",
      parameters: {
        query: z.string(),
        sites: z.array(z.string()).optional(),
        per_site: z.number().int().min(1).max(10).optional(),
      },
      implementation: async ({ query, sites, per_site }, ctx) => {
        try {
          ctx.status(`Checking prices for "${query}"…`);
          const data = await callBackend<PricesResponse>(
            base,
            "/prices",
            { query, ...(sites ? { sites } : {}), ...(per_site ? { per_site } : {}) },
            apiKey,
            timeoutMs,
            ctx.signal,
          );
          const found = data.quotes?.length ?? 0;
          const missed = data.misses?.length ?? 0;
          ctx.status(
            found
              ? `${found} price(s)` + (missed ? `, ${missed} site(s) unreadable` : "")
              : "No prices found.",
          );
          if (missed) {
            for (const m of data.misses) ctx.warn(`${m.site}: ${m.reason}`);
          }
          return JSON.stringify({
            summary: data.summary,
            // Enough to answer, cite, and say how exact the number is; brands
            // and snippets only pad context.
            quotes: (data.quotes ?? []).slice(0, 12).map((q) => ({
              site: q.site, price: q.price, title: q.title, url: q.url, method: q.method,
            })),
            misses: data.misses,
          });
        } catch (e) {
          return unreachable(e);
        }
      },
    }),
  );

  // ---- external model hand-off -------------------------------------------

  if (enableExpert) {
    tools.push(
      tool({
        name: "ask_expert",
        description:
          "Hand a hard question to a stronger external model (configured in this " +
          "plugin's settings — e.g. Claude, OpenAI, or NVIDIA NIM). It researches " +
          "the question with the same live web tools you have and returns a " +
          "finished, source-cited answer. Use it when a question needs deeper " +
          "reasoning or multi-step research than you can do well, or when your own " +
          "attempt already failed. It is slower and costs money on a paid provider, " +
          "so do NOT use it for simple lookups you can handle with web_search — and " +
          "pass the FULL question with all the context it needs, since the expert " +
          "cannot see this conversation.",
        parameters: {
          question: z.string(),
          context: z.string().optional(),
        },
        implementation: async ({ question, context }, ctx) => {
          const query = context ? `${question}\n\nContext:\n${context}` : question;
          try {
            ctx.status(
              `Asking the external model${provider ? ` (${provider}${modelName ? `/${modelName}` : ""})` : ""}…`,
            );
            const data = await callBackend<AgentResponse>(
              base,
              "/agent",
              {
                query,
                ...(provider ? { provider } : {}),
                ...(modelName ? { model: modelName } : {}),
                max_steps: expertMaxSteps,
              },
              apiKey,
              expertTimeoutMs,
              ctx.signal,
            );
            bank(data.usage);
            if (data.error) {
              // A provider problem is the user's to fix — say which and why,
              // and let the local model carry on without it.
              ctx.warn(`ask_expert failed (${data.error.kind}): ${data.error.error}`);
              return JSON.stringify({
                error: data.error.error,
                kind: data.error.kind,
                note:
                  "The external model is unavailable. Answer using your own web " +
                  "tools instead, and tell the user the expert hand-off failed.",
              });
            }
            if (showUsage) {
              ctx.status(
                `${data.provider}/${data.model} · ${fmtUsage(data.usage)} — ${spentLine()}`,
              );
            }
            const toolsUsed = (data.trace ?? []).map((t) => t.tool);
            return JSON.stringify({
              answer: data.final,
              answered_by: `${data.provider}/${data.model}`,
              research_steps: data.steps,
              tools_used: toolsUsed,
              ...(showUsage
                ? {
                    usage: {
                      total_tokens: data.usage?.total_tokens,
                      cost_usd: data.usage?.cost_usd,
                    },
                  }
                : {}),
              note:
                "This answer came from an external model that researched the web. " +
                "Relay it to the user with its sources; say it was verified by " +
                `${data.provider} if that matters.`,
            });
          } catch (e) {
            return unreachable(e);
          }
        },
      }),
    );
  }

  tools.push(
    tool({
      name: "studyweb_status",
      description:
        "Report whether the studyweb backend and each model provider are " +
        "connected, and what the external models have cost so far. Use this when " +
        "the user asks whether your tools/web search/external model are working, " +
        "or after a tool failed, so you can tell them exactly what is broken.",
      parameters: {},
      implementation: async (_args, ctx) => {
        ctx.status("Checking backend and providers…");
        const out: Record<string, unknown> = { backend_url: base };
        try {
          const health = await getBackend<{ status: string; version: string }>(
            base, "/health", apiKey, 8000, ctx.signal);
          out.backend = `connected (studyweb ${health.version})`;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          out.backend = `NOT reachable: ${msg}`;
          out.fix = "Start it with `studyweb serve --port 8787`, or correct the URL " +
            "in this plugin's settings. Web search cannot work until then.";
          return JSON.stringify(out);
        }
        try {
          const data = await getBackend<ProvidersResponse>(
            base, "/providers?probe=1", apiKey, 20_000, ctx.signal);
          out.default_provider = data.default;
          out.configured_provider = providerChoice;
          out.providers = (data.providers ?? []).map((p) => ({
            id: p.provider,
            state: p.status,
            meaning: explainStatus(p, base),
            model: p.model || undefined,
            local: p.local,
          }));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          out.providers = `could not check: ${msg}`;
        }
        try {
          const usage = await getBackend<UsageSummary>(
            base, "/usage", apiKey, 8000, ctx.signal);
          out.usage = {
            this_chat: spentLine(),
            backend_session: `${usage.session.requests} call(s) · ` +
              `${usage.session.total_tokens.toLocaleString()} tokens · ${fmtCost(usage.session.cost_usd)}`,
            all_time: `${usage.total.requests} call(s) · ` +
              `${usage.total.total_tokens.toLocaleString()} tokens · ${fmtCost(usage.total.cost_usd)}`,
          };
        } catch {
          out.usage = { this_chat: spentLine() };
        }
        return JSON.stringify(out);
      },
    }),
  );

  return tools;
}
