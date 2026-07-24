"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/configSchematics.ts
var import_sdk, configSchematics;
var init_configSchematics = __esm({
  "src/configSchematics.ts"() {
    "use strict";
    import_sdk = require("@lmstudio/sdk");
    configSchematics = (0, import_sdk.createConfigSchematics)().field(
      "studywebUrl",
      "string",
      {
        displayName: "studyweb backend URL",
        hint: "Where `studyweb serve` is running. Change host/port here if you use a different one.",
        placeholder: "http://localhost:8787"
      },
      "http://localhost:8787"
    ).field(
      "maxResults",
      "numeric",
      {
        displayName: "Default max results",
        hint: "How many sources web_search returns by default.",
        int: true,
        min: 1,
        max: 15,
        slider: { min: 1, max: 15, step: 1 }
      },
      5
    ).field(
      "searchDepth",
      "select",
      {
        displayName: "Search depth",
        hint: "'advanced' fetches & ranks page content (better answers); 'basic' is snippet-only (faster).",
        options: [
          { value: "advanced", displayName: "Advanced (read & rank pages)" },
          { value: "basic", displayName: "Basic (snippets only)" }
        ]
      },
      "advanced"
    ).field(
      "apiKey",
      "string",
      {
        displayName: "studyweb API key (optional)",
        hint: "Only needed if the backend was started with STUDYWEB_API_KEY set.",
        isProtected: true
      },
      ""
    ).build();
  }
});

// src/toolsProvider.ts
async function callBackend(base, path, body, apiKey) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9e4);
  try {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
async function toolsProvider(ctl) {
  const cfg = ctl.getPluginConfig(configSchematics);
  const base = cfg.get("studywebUrl").replace(/\/+$/, "");
  const apiKey = cfg.get("apiKey");
  const defaultMax = cfg.get("maxResults");
  const depth = cfg.get("searchDepth");
  const unreachable = (e) => `Error reaching the studyweb backend at ${base}: ${e?.message ?? e}. Make sure \`studyweb serve\` is running and the URL in this plugin's settings is correct.`;
  const tools = [];
  tools.push(
    (0, import_sdk2.tool)({
      name: "web_search",
      description: 'Search the live internet and return relevant sources plus a short, locally-extracted, source-grounded answer. Use this for current facts, prices, data, or anything you are unsure about. `include_domains` restricts results to specific sites, e.g. ["danawa.com"]. Always cite the source URLs you rely on.',
      parameters: {
        query: import_zod.z.string(),
        max_results: import_zod.z.number().int().min(1).max(15).optional(),
        include_domains: import_zod.z.array(import_zod.z.string()).optional()
      },
      implementation: async ({ query, max_results, include_domains }) => {
        try {
          const data = await callBackend(
            base,
            "/search",
            {
              query,
              max_results: max_results ?? defaultMax,
              search_depth: depth,
              include_answer: true,
              ...include_domains ? { include_domains } : {}
            },
            apiKey
          );
          const results = (data.results ?? []).map((r) => ({
            title: r.title,
            url: r.url,
            content: r.content,
            score: r.score
          }));
          return JSON.stringify({ answer: data.answer ?? "", results });
        } catch (e) {
          return unreachable(e);
        }
      }
    })
  );
  tools.push(
    (0, import_sdk2.tool)({
      name: "open_url",
      description: "Fetch one web page and return its cleaned main text as Markdown. Use after web_search to read a promising source in full, or when the user gives you a specific URL to read.",
      parameters: { url: import_zod.z.string() },
      implementation: async ({ url }) => {
        try {
          const data = await callBackend(
            base,
            "/extract",
            { urls: [url], include_raw_content: false },
            apiKey
          );
          const r = (data.results ?? [])[0];
          if (!r) {
            const f = (data.failed_results ?? [])[0];
            return `Could not read ${url}: ${f?.error ?? "unknown error"}`;
          }
          return JSON.stringify({
            url: r.url,
            title: r.title,
            content: (r.content ?? "").slice(0, 6e3)
          });
        } catch (e) {
          return unreachable(e);
        }
      }
    })
  );
  tools.push(
    (0, import_sdk2.tool)({
      name: "collect_rag",
      description: "Search and crawl the web on a topic and return cleaned, RAG-ready text chunks with metadata \u2014 useful for building a study dataset.",
      parameters: {
        query: import_zod.z.string(),
        max_results: import_zod.z.number().int().min(1).max(10).optional()
      },
      implementation: async ({ query, max_results }) => {
        try {
          const data = await callBackend(
            base,
            "/rag",
            { query, max_results: max_results ?? defaultMax },
            apiKey
          );
          const sample = (data.chunks ?? []).slice(0, 5).map((c) => ({
            source_url: c.metadata?.source_url,
            text: (c.text ?? "").slice(0, 300)
          }));
          return JSON.stringify({
            n_documents: data.n_documents,
            n_chunks: data.n_chunks,
            sample_chunks: sample
          });
        } catch (e) {
          return unreachable(e);
        }
      }
    })
  );
  return tools;
}
var import_sdk2, import_zod;
var init_toolsProvider = __esm({
  "src/toolsProvider.ts"() {
    "use strict";
    import_sdk2 = require("@lmstudio/sdk");
    import_zod = require("zod");
    init_configSchematics();
  }
});

// src/index.ts
var src_exports = {};
__export(src_exports, {
  main: () => main
});
async function main(context) {
  context.withConfigSchematics(configSchematics);
  context.withToolsProvider(toolsProvider);
}
var init_src = __esm({
  "src/index.ts"() {
    "use strict";
    init_configSchematics();
    init_toolsProvider();
  }
});

// .lmstudio/entry.ts
var import_sdk3 = require("@lmstudio/sdk");
var clientIdentifier = process.env.LMS_PLUGIN_CLIENT_IDENTIFIER;
var clientPasskey = process.env.LMS_PLUGIN_CLIENT_PASSKEY;
var baseUrl = process.env.LMS_PLUGIN_BASE_URL;
var client = new import_sdk3.LMStudioClient({
  clientIdentifier,
  clientPasskey,
  baseUrl
});
globalThis.__LMS_PLUGIN_CONTEXT = true;
var predictionLoopHandlerSet = false;
var promptPreprocessorSet = false;
var configSchematicsSet = false;
var globalConfigSchematicsSet = false;
var toolsProviderSet = false;
var generatorSet = false;
var selfRegistrationHost = client.plugins.getSelfRegistrationHost();
var pluginContext = {
  withPredictionLoopHandler: (generate) => {
    if (predictionLoopHandlerSet) {
      throw new Error("PredictionLoopHandler already registered");
    }
    if (toolsProviderSet) {
      throw new Error("PredictionLoopHandler cannot be used with a tools provider");
    }
    predictionLoopHandlerSet = true;
    selfRegistrationHost.setPredictionLoopHandler(generate);
    return pluginContext;
  },
  withPromptPreprocessor: (preprocess) => {
    if (promptPreprocessorSet) {
      throw new Error("PromptPreprocessor already registered");
    }
    promptPreprocessorSet = true;
    selfRegistrationHost.setPromptPreprocessor(preprocess);
    return pluginContext;
  },
  withConfigSchematics: (configSchematics2) => {
    if (configSchematicsSet) {
      throw new Error("Config schematics already registered");
    }
    configSchematicsSet = true;
    selfRegistrationHost.setConfigSchematics(configSchematics2);
    return pluginContext;
  },
  withGlobalConfigSchematics: (globalConfigSchematics) => {
    if (globalConfigSchematicsSet) {
      throw new Error("Global config schematics already registered");
    }
    globalConfigSchematicsSet = true;
    selfRegistrationHost.setGlobalConfigSchematics(globalConfigSchematics);
    return pluginContext;
  },
  withToolsProvider: (toolsProvider2) => {
    if (toolsProviderSet) {
      throw new Error("Tools provider already registered");
    }
    if (predictionLoopHandlerSet) {
      throw new Error("Tools provider cannot be used with a predictionLoopHandler");
    }
    toolsProviderSet = true;
    selfRegistrationHost.setToolsProvider(toolsProvider2);
    return pluginContext;
  },
  withGenerator: (generator) => {
    if (generatorSet) {
      throw new Error("Generator already registered");
    }
    generatorSet = true;
    selfRegistrationHost.setGenerator(generator);
    return pluginContext;
  }
};
Promise.resolve().then(() => (init_src(), src_exports)).then(async (module2) => {
  return await module2.main(pluginContext);
}).then(() => {
  selfRegistrationHost.initCompleted();
}).catch((error) => {
  console.error("Failed to execute the main function of the plugin.");
  console.error(error);
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL2NvbmZpZ1NjaGVtYXRpY3MudHMiLCAiLi4vc3JjL3Rvb2xzUHJvdmlkZXIudHMiLCAiLi4vc3JjL2luZGV4LnRzIiwgImVudHJ5LnRzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyJpbXBvcnQgeyBjcmVhdGVDb25maWdTY2hlbWF0aWNzIH0gZnJvbSBcIkBsbXN0dWRpby9zZGtcIjtcblxuLy8gUGVyLWNoYXQgY29uZmlndXJhdGlvbiwgZWRpdGFibGUgaW4gdGhlIExNIFN0dWRpbyBHVUkuIEtlZXBpbmcgdGhlIGJhY2tlbmRcbi8vIFVSTCBoZXJlIGlzIHdoYXQgbWFrZXMgdGhlIHBsdWdpbiBwb3J0L2hvc3QtZmxleGlibGUgXHUyMDE0IG5vIGNvZGUgZWRpdHMgbmVlZGVkLlxuZXhwb3J0IGNvbnN0IGNvbmZpZ1NjaGVtYXRpY3MgPSBjcmVhdGVDb25maWdTY2hlbWF0aWNzKClcbiAgLmZpZWxkKFxuICAgIFwic3R1ZHl3ZWJVcmxcIixcbiAgICBcInN0cmluZ1wiLFxuICAgIHtcbiAgICAgIGRpc3BsYXlOYW1lOiBcInN0dWR5d2ViIGJhY2tlbmQgVVJMXCIsXG4gICAgICBoaW50OiBcIldoZXJlIGBzdHVkeXdlYiBzZXJ2ZWAgaXMgcnVubmluZy4gQ2hhbmdlIGhvc3QvcG9ydCBoZXJlIGlmIHlvdSB1c2UgYSBkaWZmZXJlbnQgb25lLlwiLFxuICAgICAgcGxhY2Vob2xkZXI6IFwiaHR0cDovL2xvY2FsaG9zdDo4Nzg3XCIsXG4gICAgfSxcbiAgICBcImh0dHA6Ly9sb2NhbGhvc3Q6ODc4N1wiLFxuICApXG4gIC5maWVsZChcbiAgICBcIm1heFJlc3VsdHNcIixcbiAgICBcIm51bWVyaWNcIixcbiAgICB7XG4gICAgICBkaXNwbGF5TmFtZTogXCJEZWZhdWx0IG1heCByZXN1bHRzXCIsXG4gICAgICBoaW50OiBcIkhvdyBtYW55IHNvdXJjZXMgd2ViX3NlYXJjaCByZXR1cm5zIGJ5IGRlZmF1bHQuXCIsXG4gICAgICBpbnQ6IHRydWUsXG4gICAgICBtaW46IDEsXG4gICAgICBtYXg6IDE1LFxuICAgICAgc2xpZGVyOiB7IG1pbjogMSwgbWF4OiAxNSwgc3RlcDogMSB9LFxuICAgIH0sXG4gICAgNSxcbiAgKVxuICAuZmllbGQoXG4gICAgXCJzZWFyY2hEZXB0aFwiLFxuICAgIFwic2VsZWN0XCIsXG4gICAge1xuICAgICAgZGlzcGxheU5hbWU6IFwiU2VhcmNoIGRlcHRoXCIsXG4gICAgICBoaW50OiBcIidhZHZhbmNlZCcgZmV0Y2hlcyAmIHJhbmtzIHBhZ2UgY29udGVudCAoYmV0dGVyIGFuc3dlcnMpOyAnYmFzaWMnIGlzIHNuaXBwZXQtb25seSAoZmFzdGVyKS5cIixcbiAgICAgIG9wdGlvbnM6IFtcbiAgICAgICAgeyB2YWx1ZTogXCJhZHZhbmNlZFwiLCBkaXNwbGF5TmFtZTogXCJBZHZhbmNlZCAocmVhZCAmIHJhbmsgcGFnZXMpXCIgfSxcbiAgICAgICAgeyB2YWx1ZTogXCJiYXNpY1wiLCBkaXNwbGF5TmFtZTogXCJCYXNpYyAoc25pcHBldHMgb25seSlcIiB9LFxuICAgICAgXSxcbiAgICB9LFxuICAgIFwiYWR2YW5jZWRcIixcbiAgKVxuICAuZmllbGQoXG4gICAgXCJhcGlLZXlcIixcbiAgICBcInN0cmluZ1wiLFxuICAgIHtcbiAgICAgIGRpc3BsYXlOYW1lOiBcInN0dWR5d2ViIEFQSSBrZXkgKG9wdGlvbmFsKVwiLFxuICAgICAgaGludDogXCJPbmx5IG5lZWRlZCBpZiB0aGUgYmFja2VuZCB3YXMgc3RhcnRlZCB3aXRoIFNUVURZV0VCX0FQSV9LRVkgc2V0LlwiLFxuICAgICAgaXNQcm90ZWN0ZWQ6IHRydWUsXG4gICAgfSxcbiAgICBcIlwiLFxuICApXG4gIC5idWlsZCgpO1xuIiwgImltcG9ydCB7IHRvb2wsIFRvb2wsIFRvb2xzUHJvdmlkZXJDb250cm9sbGVyIH0gZnJvbSBcIkBsbXN0dWRpby9zZGtcIjtcbmltcG9ydCB7IHogfSBmcm9tIFwiem9kXCI7XG5pbXBvcnQgeyBjb25maWdTY2hlbWF0aWNzIH0gZnJvbSBcIi4vY29uZmlnU2NoZW1hdGljc1wiO1xuXG4vKiogUE9TVCBKU09OIHRvIHRoZSBzdHVkeXdlYiBiYWNrZW5kIHdpdGggYSB0aW1lb3V0OyB0aHJvd3Mgb24gbm9uLTJ4eC4gKi9cbmFzeW5jIGZ1bmN0aW9uIGNhbGxCYWNrZW5kKFxuICBiYXNlOiBzdHJpbmcsXG4gIHBhdGg6IHN0cmluZyxcbiAgYm9keTogdW5rbm93bixcbiAgYXBpS2V5OiBzdHJpbmcsXG4pOiBQcm9taXNlPGFueT4ge1xuICBjb25zdCBoZWFkZXJzOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmc+ID0geyBcIkNvbnRlbnQtVHlwZVwiOiBcImFwcGxpY2F0aW9uL2pzb25cIiB9O1xuICBpZiAoYXBpS2V5KSBoZWFkZXJzW1wiQXV0aG9yaXphdGlvblwiXSA9IGBCZWFyZXIgJHthcGlLZXl9YDtcbiAgY29uc3QgY29udHJvbGxlciA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTtcbiAgY29uc3QgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IGNvbnRyb2xsZXIuYWJvcnQoKSwgOTBfMDAwKTtcbiAgdHJ5IHtcbiAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaChgJHtiYXNlfSR7cGF0aH1gLCB7XG4gICAgICBtZXRob2Q6IFwiUE9TVFwiLFxuICAgICAgaGVhZGVycyxcbiAgICAgIGJvZHk6IEpTT04uc3RyaW5naWZ5KGJvZHkpLFxuICAgICAgc2lnbmFsOiBjb250cm9sbGVyLnNpZ25hbCxcbiAgICB9KTtcbiAgICBpZiAoIXJlcy5vaykge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzLnN0YXR1c306ICR7KGF3YWl0IHJlcy50ZXh0KCkpLnNsaWNlKDAsIDIwMCl9YCk7XG4gICAgfVxuICAgIHJldHVybiBhd2FpdCByZXMuanNvbigpO1xuICB9IGZpbmFsbHkge1xuICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gIH1cbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHRvb2xzUHJvdmlkZXIoY3RsOiBUb29sc1Byb3ZpZGVyQ29udHJvbGxlcikge1xuICBjb25zdCBjZmcgPSBjdGwuZ2V0UGx1Z2luQ29uZmlnKGNvbmZpZ1NjaGVtYXRpY3MpO1xuICBjb25zdCBiYXNlID0gY2ZnLmdldChcInN0dWR5d2ViVXJsXCIpLnJlcGxhY2UoL1xcLyskLywgXCJcIik7XG4gIGNvbnN0IGFwaUtleSA9IGNmZy5nZXQoXCJhcGlLZXlcIik7XG4gIGNvbnN0IGRlZmF1bHRNYXggPSBjZmcuZ2V0KFwibWF4UmVzdWx0c1wiKTtcbiAgY29uc3QgZGVwdGggPSBjZmcuZ2V0KFwic2VhcmNoRGVwdGhcIik7XG5cbiAgY29uc3QgdW5yZWFjaGFibGUgPSAoZTogYW55KSA9PlxuICAgIGBFcnJvciByZWFjaGluZyB0aGUgc3R1ZHl3ZWIgYmFja2VuZCBhdCAke2Jhc2V9OiAke2U/Lm1lc3NhZ2UgPz8gZX0uIGAgK1xuICAgIGBNYWtlIHN1cmUgXFxgc3R1ZHl3ZWIgc2VydmVcXGAgaXMgcnVubmluZyBhbmQgdGhlIFVSTCBpbiB0aGlzIHBsdWdpbidzIGAgK1xuICAgIGBzZXR0aW5ncyBpcyBjb3JyZWN0LmA7XG5cbiAgY29uc3QgdG9vbHM6IFRvb2xbXSA9IFtdO1xuXG4gIHRvb2xzLnB1c2goXG4gICAgdG9vbCh7XG4gICAgICBuYW1lOiBcIndlYl9zZWFyY2hcIixcbiAgICAgIGRlc2NyaXB0aW9uOlxuICAgICAgICBcIlNlYXJjaCB0aGUgbGl2ZSBpbnRlcm5ldCBhbmQgcmV0dXJuIHJlbGV2YW50IHNvdXJjZXMgcGx1cyBhIHNob3J0LCBcIiArXG4gICAgICAgIFwibG9jYWxseS1leHRyYWN0ZWQsIHNvdXJjZS1ncm91bmRlZCBhbnN3ZXIuIFVzZSB0aGlzIGZvciBjdXJyZW50IGZhY3RzLCBcIiArXG4gICAgICAgIFwicHJpY2VzLCBkYXRhLCBvciBhbnl0aGluZyB5b3UgYXJlIHVuc3VyZSBhYm91dC4gYGluY2x1ZGVfZG9tYWluc2AgXCIgK1xuICAgICAgICAncmVzdHJpY3RzIHJlc3VsdHMgdG8gc3BlY2lmaWMgc2l0ZXMsIGUuZy4gW1wiZGFuYXdhLmNvbVwiXS4gQWx3YXlzIGNpdGUgJyArXG4gICAgICAgIFwidGhlIHNvdXJjZSBVUkxzIHlvdSByZWx5IG9uLlwiLFxuICAgICAgcGFyYW1ldGVyczoge1xuICAgICAgICBxdWVyeTogei5zdHJpbmcoKSxcbiAgICAgICAgbWF4X3Jlc3VsdHM6IHoubnVtYmVyKCkuaW50KCkubWluKDEpLm1heCgxNSkub3B0aW9uYWwoKSxcbiAgICAgICAgaW5jbHVkZV9kb21haW5zOiB6LmFycmF5KHouc3RyaW5nKCkpLm9wdGlvbmFsKCksXG4gICAgICB9LFxuICAgICAgaW1wbGVtZW50YXRpb246IGFzeW5jICh7IHF1ZXJ5LCBtYXhfcmVzdWx0cywgaW5jbHVkZV9kb21haW5zIH0pID0+IHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBjb25zdCBkYXRhID0gYXdhaXQgY2FsbEJhY2tlbmQoXG4gICAgICAgICAgICBiYXNlLFxuICAgICAgICAgICAgXCIvc2VhcmNoXCIsXG4gICAgICAgICAgICB7XG4gICAgICAgICAgICAgIHF1ZXJ5LFxuICAgICAgICAgICAgICBtYXhfcmVzdWx0czogbWF4X3Jlc3VsdHMgPz8gZGVmYXVsdE1heCxcbiAgICAgICAgICAgICAgc2VhcmNoX2RlcHRoOiBkZXB0aCxcbiAgICAgICAgICAgICAgaW5jbHVkZV9hbnN3ZXI6IHRydWUsXG4gICAgICAgICAgICAgIC4uLihpbmNsdWRlX2RvbWFpbnMgPyB7IGluY2x1ZGVfZG9tYWlucyB9IDoge30pLFxuICAgICAgICAgICAgfSxcbiAgICAgICAgICAgIGFwaUtleSxcbiAgICAgICAgICApO1xuICAgICAgICAgIGNvbnN0IHJlc3VsdHMgPSAoZGF0YS5yZXN1bHRzID8/IFtdKS5tYXAoKHI6IGFueSkgPT4gKHtcbiAgICAgICAgICAgIHRpdGxlOiByLnRpdGxlLFxuICAgICAgICAgICAgdXJsOiByLnVybCxcbiAgICAgICAgICAgIGNvbnRlbnQ6IHIuY29udGVudCxcbiAgICAgICAgICAgIHNjb3JlOiByLnNjb3JlLFxuICAgICAgICAgIH0pKTtcbiAgICAgICAgICByZXR1cm4gSlNPTi5zdHJpbmdpZnkoeyBhbnN3ZXI6IGRhdGEuYW5zd2VyID8/IFwiXCIsIHJlc3VsdHMgfSk7XG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgICAgICByZXR1cm4gdW5yZWFjaGFibGUoZSk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgfSksXG4gICk7XG5cbiAgdG9vbHMucHVzaChcbiAgICB0b29sKHtcbiAgICAgIG5hbWU6IFwib3Blbl91cmxcIixcbiAgICAgIGRlc2NyaXB0aW9uOlxuICAgICAgICBcIkZldGNoIG9uZSB3ZWIgcGFnZSBhbmQgcmV0dXJuIGl0cyBjbGVhbmVkIG1haW4gdGV4dCBhcyBNYXJrZG93bi4gVXNlIFwiICtcbiAgICAgICAgXCJhZnRlciB3ZWJfc2VhcmNoIHRvIHJlYWQgYSBwcm9taXNpbmcgc291cmNlIGluIGZ1bGwsIG9yIHdoZW4gdGhlIHVzZXIgXCIgK1xuICAgICAgICBcImdpdmVzIHlvdSBhIHNwZWNpZmljIFVSTCB0byByZWFkLlwiLFxuICAgICAgcGFyYW1ldGVyczogeyB1cmw6IHouc3RyaW5nKCkgfSxcbiAgICAgIGltcGxlbWVudGF0aW9uOiBhc3luYyAoeyB1cmwgfSkgPT4ge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsQmFja2VuZChcbiAgICAgICAgICAgIGJhc2UsXG4gICAgICAgICAgICBcIi9leHRyYWN0XCIsXG4gICAgICAgICAgICB7IHVybHM6IFt1cmxdLCBpbmNsdWRlX3Jhd19jb250ZW50OiBmYWxzZSB9LFxuICAgICAgICAgICAgYXBpS2V5LFxuICAgICAgICAgICk7XG4gICAgICAgICAgY29uc3QgciA9IChkYXRhLnJlc3VsdHMgPz8gW10pWzBdO1xuICAgICAgICAgIGlmICghcikge1xuICAgICAgICAgICAgY29uc3QgZiA9IChkYXRhLmZhaWxlZF9yZXN1bHRzID8/IFtdKVswXTtcbiAgICAgICAgICAgIHJldHVybiBgQ291bGQgbm90IHJlYWQgJHt1cmx9OiAke2Y/LmVycm9yID8/IFwidW5rbm93biBlcnJvclwifWA7XG4gICAgICAgICAgfVxuICAgICAgICAgIHJldHVybiBKU09OLnN0cmluZ2lmeSh7XG4gICAgICAgICAgICB1cmw6IHIudXJsLFxuICAgICAgICAgICAgdGl0bGU6IHIudGl0bGUsXG4gICAgICAgICAgICBjb250ZW50OiAoci5jb250ZW50ID8/IFwiXCIpLnNsaWNlKDAsIDYwMDApLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9IGNhdGNoIChlKSB7XG4gICAgICAgICAgcmV0dXJuIHVucmVhY2hhYmxlKGUpO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgIH0pLFxuICApO1xuXG4gIHRvb2xzLnB1c2goXG4gICAgdG9vbCh7XG4gICAgICBuYW1lOiBcImNvbGxlY3RfcmFnXCIsXG4gICAgICBkZXNjcmlwdGlvbjpcbiAgICAgICAgXCJTZWFyY2ggYW5kIGNyYXdsIHRoZSB3ZWIgb24gYSB0b3BpYyBhbmQgcmV0dXJuIGNsZWFuZWQsIFJBRy1yZWFkeSB0ZXh0IFwiICtcbiAgICAgICAgXCJjaHVua3Mgd2l0aCBtZXRhZGF0YSBcdTIwMTQgdXNlZnVsIGZvciBidWlsZGluZyBhIHN0dWR5IGRhdGFzZXQuXCIsXG4gICAgICBwYXJhbWV0ZXJzOiB7XG4gICAgICAgIHF1ZXJ5OiB6LnN0cmluZygpLFxuICAgICAgICBtYXhfcmVzdWx0czogei5udW1iZXIoKS5pbnQoKS5taW4oMSkubWF4KDEwKS5vcHRpb25hbCgpLFxuICAgICAgfSxcbiAgICAgIGltcGxlbWVudGF0aW9uOiBhc3luYyAoeyBxdWVyeSwgbWF4X3Jlc3VsdHMgfSkgPT4ge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCBjYWxsQmFja2VuZChcbiAgICAgICAgICAgIGJhc2UsXG4gICAgICAgICAgICBcIi9yYWdcIixcbiAgICAgICAgICAgIHsgcXVlcnksIG1heF9yZXN1bHRzOiBtYXhfcmVzdWx0cyA/PyBkZWZhdWx0TWF4IH0sXG4gICAgICAgICAgICBhcGlLZXksXG4gICAgICAgICAgKTtcbiAgICAgICAgICBjb25zdCBzYW1wbGUgPSAoZGF0YS5jaHVua3MgPz8gW10pLnNsaWNlKDAsIDUpLm1hcCgoYzogYW55KSA9PiAoe1xuICAgICAgICAgICAgc291cmNlX3VybDogYy5tZXRhZGF0YT8uc291cmNlX3VybCxcbiAgICAgICAgICAgIHRleHQ6IChjLnRleHQgPz8gXCJcIikuc2xpY2UoMCwgMzAwKSxcbiAgICAgICAgICB9KSk7XG4gICAgICAgICAgcmV0dXJuIEpTT04uc3RyaW5naWZ5KHtcbiAgICAgICAgICAgIG5fZG9jdW1lbnRzOiBkYXRhLm5fZG9jdW1lbnRzLFxuICAgICAgICAgICAgbl9jaHVua3M6IGRhdGEubl9jaHVua3MsXG4gICAgICAgICAgICBzYW1wbGVfY2h1bmtzOiBzYW1wbGUsXG4gICAgICAgICAgfSk7XG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgICAgICByZXR1cm4gdW5yZWFjaGFibGUoZSk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgfSksXG4gICk7XG5cbiAgcmV0dXJuIHRvb2xzO1xufVxuIiwgImltcG9ydCB7IHR5cGUgUGx1Z2luQ29udGV4dCB9IGZyb20gXCJAbG1zdHVkaW8vc2RrXCI7XG5pbXBvcnQgeyBjb25maWdTY2hlbWF0aWNzIH0gZnJvbSBcIi4vY29uZmlnU2NoZW1hdGljc1wiO1xuaW1wb3J0IHsgdG9vbHNQcm92aWRlciB9IGZyb20gXCIuL3Rvb2xzUHJvdmlkZXJcIjtcblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIG1haW4oY29udGV4dDogUGx1Z2luQ29udGV4dCkge1xuICBjb250ZXh0LndpdGhDb25maWdTY2hlbWF0aWNzKGNvbmZpZ1NjaGVtYXRpY3MpO1xuICBjb250ZXh0LndpdGhUb29sc1Byb3ZpZGVyKHRvb2xzUHJvdmlkZXIpO1xufVxuIiwgImltcG9ydCB7IExNU3R1ZGlvQ2xpZW50LCB0eXBlIFBsdWdpbkNvbnRleHQgfSBmcm9tIFwiQGxtc3R1ZGlvL3Nka1wiO1xuXG5kZWNsYXJlIHZhciBwcm9jZXNzOiBhbnk7XG5cbi8vIFdlIHJlY2VpdmUgcnVudGltZSBpbmZvcm1hdGlvbiBpbiB0aGUgZW52aXJvbm1lbnQgdmFyaWFibGVzLlxuY29uc3QgY2xpZW50SWRlbnRpZmllciA9IHByb2Nlc3MuZW52LkxNU19QTFVHSU5fQ0xJRU5UX0lERU5USUZJRVI7XG5jb25zdCBjbGllbnRQYXNza2V5ID0gcHJvY2Vzcy5lbnYuTE1TX1BMVUdJTl9DTElFTlRfUEFTU0tFWTtcbmNvbnN0IGJhc2VVcmwgPSBwcm9jZXNzLmVudi5MTVNfUExVR0lOX0JBU0VfVVJMO1xuXG5jb25zdCBjbGllbnQgPSBuZXcgTE1TdHVkaW9DbGllbnQoe1xuICBjbGllbnRJZGVudGlmaWVyLFxuICBjbGllbnRQYXNza2V5LFxuICBiYXNlVXJsLFxufSk7XG5cbihnbG9iYWxUaGlzIGFzIGFueSkuX19MTVNfUExVR0lOX0NPTlRFWFQgPSB0cnVlO1xuXG5sZXQgcHJlZGljdGlvbkxvb3BIYW5kbGVyU2V0ID0gZmFsc2U7XG5sZXQgcHJvbXB0UHJlcHJvY2Vzc29yU2V0ID0gZmFsc2U7XG5sZXQgY29uZmlnU2NoZW1hdGljc1NldCA9IGZhbHNlO1xubGV0IGdsb2JhbENvbmZpZ1NjaGVtYXRpY3NTZXQgPSBmYWxzZTtcbmxldCB0b29sc1Byb3ZpZGVyU2V0ID0gZmFsc2U7XG5sZXQgZ2VuZXJhdG9yU2V0ID0gZmFsc2U7XG5cbmNvbnN0IHNlbGZSZWdpc3RyYXRpb25Ib3N0ID0gY2xpZW50LnBsdWdpbnMuZ2V0U2VsZlJlZ2lzdHJhdGlvbkhvc3QoKTtcblxuY29uc3QgcGx1Z2luQ29udGV4dDogUGx1Z2luQ29udGV4dCA9IHtcbiAgd2l0aFByZWRpY3Rpb25Mb29wSGFuZGxlcjogKGdlbmVyYXRlKSA9PiB7XG4gICAgaWYgKHByZWRpY3Rpb25Mb29wSGFuZGxlclNldCkge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKFwiUHJlZGljdGlvbkxvb3BIYW5kbGVyIGFscmVhZHkgcmVnaXN0ZXJlZFwiKTtcbiAgICB9XG4gICAgaWYgKHRvb2xzUHJvdmlkZXJTZXQpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcihcIlByZWRpY3Rpb25Mb29wSGFuZGxlciBjYW5ub3QgYmUgdXNlZCB3aXRoIGEgdG9vbHMgcHJvdmlkZXJcIik7XG4gICAgfVxuXG4gICAgcHJlZGljdGlvbkxvb3BIYW5kbGVyU2V0ID0gdHJ1ZTtcbiAgICBzZWxmUmVnaXN0cmF0aW9uSG9zdC5zZXRQcmVkaWN0aW9uTG9vcEhhbmRsZXIoZ2VuZXJhdGUpO1xuICAgIHJldHVybiBwbHVnaW5Db250ZXh0O1xuICB9LFxuICB3aXRoUHJvbXB0UHJlcHJvY2Vzc29yOiAocHJlcHJvY2VzcykgPT4ge1xuICAgIGlmIChwcm9tcHRQcmVwcm9jZXNzb3JTZXQpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcihcIlByb21wdFByZXByb2Nlc3NvciBhbHJlYWR5IHJlZ2lzdGVyZWRcIik7XG4gICAgfVxuICAgIHByb21wdFByZXByb2Nlc3NvclNldCA9IHRydWU7XG4gICAgc2VsZlJlZ2lzdHJhdGlvbkhvc3Quc2V0UHJvbXB0UHJlcHJvY2Vzc29yKHByZXByb2Nlc3MpO1xuICAgIHJldHVybiBwbHVnaW5Db250ZXh0O1xuICB9LFxuICB3aXRoQ29uZmlnU2NoZW1hdGljczogKGNvbmZpZ1NjaGVtYXRpY3MpID0+IHtcbiAgICBpZiAoY29uZmlnU2NoZW1hdGljc1NldCkge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKFwiQ29uZmlnIHNjaGVtYXRpY3MgYWxyZWFkeSByZWdpc3RlcmVkXCIpO1xuICAgIH1cbiAgICBjb25maWdTY2hlbWF0aWNzU2V0ID0gdHJ1ZTtcbiAgICBzZWxmUmVnaXN0cmF0aW9uSG9zdC5zZXRDb25maWdTY2hlbWF0aWNzKGNvbmZpZ1NjaGVtYXRpY3MpO1xuICAgIHJldHVybiBwbHVnaW5Db250ZXh0O1xuICB9LFxuICB3aXRoR2xvYmFsQ29uZmlnU2NoZW1hdGljczogKGdsb2JhbENvbmZpZ1NjaGVtYXRpY3MpID0+IHtcbiAgICBpZiAoZ2xvYmFsQ29uZmlnU2NoZW1hdGljc1NldCkge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKFwiR2xvYmFsIGNvbmZpZyBzY2hlbWF0aWNzIGFscmVhZHkgcmVnaXN0ZXJlZFwiKTtcbiAgICB9XG4gICAgZ2xvYmFsQ29uZmlnU2NoZW1hdGljc1NldCA9IHRydWU7XG4gICAgc2VsZlJlZ2lzdHJhdGlvbkhvc3Quc2V0R2xvYmFsQ29uZmlnU2NoZW1hdGljcyhnbG9iYWxDb25maWdTY2hlbWF0aWNzKTtcbiAgICByZXR1cm4gcGx1Z2luQ29udGV4dDtcbiAgfSxcbiAgd2l0aFRvb2xzUHJvdmlkZXI6ICh0b29sc1Byb3ZpZGVyKSA9PiB7XG4gICAgaWYgKHRvb2xzUHJvdmlkZXJTZXQpIHtcbiAgICAgIHRocm93IG5ldyBFcnJvcihcIlRvb2xzIHByb3ZpZGVyIGFscmVhZHkgcmVnaXN0ZXJlZFwiKTtcbiAgICB9XG4gICAgaWYgKHByZWRpY3Rpb25Mb29wSGFuZGxlclNldCkge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKFwiVG9vbHMgcHJvdmlkZXIgY2Fubm90IGJlIHVzZWQgd2l0aCBhIHByZWRpY3Rpb25Mb29wSGFuZGxlclwiKTtcbiAgICB9XG5cbiAgICB0b29sc1Byb3ZpZGVyU2V0ID0gdHJ1ZTtcbiAgICBzZWxmUmVnaXN0cmF0aW9uSG9zdC5zZXRUb29sc1Byb3ZpZGVyKHRvb2xzUHJvdmlkZXIpO1xuICAgIHJldHVybiBwbHVnaW5Db250ZXh0O1xuICB9LFxuICB3aXRoR2VuZXJhdG9yOiAoZ2VuZXJhdG9yKSA9PiB7XG4gICAgaWYgKGdlbmVyYXRvclNldCkge1xuICAgICAgdGhyb3cgbmV3IEVycm9yKFwiR2VuZXJhdG9yIGFscmVhZHkgcmVnaXN0ZXJlZFwiKTtcbiAgICB9XG5cbiAgICBnZW5lcmF0b3JTZXQgPSB0cnVlO1xuICAgIHNlbGZSZWdpc3RyYXRpb25Ib3N0LnNldEdlbmVyYXRvcihnZW5lcmF0b3IpO1xuICAgIHJldHVybiBwbHVnaW5Db250ZXh0O1xuICB9LFxufTtcblxuaW1wb3J0KFwiLi8uLi9zcmMvaW5kZXgudHNcIikudGhlbihhc3luYyBtb2R1bGUgPT4ge1xuICByZXR1cm4gYXdhaXQgbW9kdWxlLm1haW4ocGx1Z2luQ29udGV4dCk7XG59KS50aGVuKCgpID0+IHtcbiAgc2VsZlJlZ2lzdHJhdGlvbkhvc3QuaW5pdENvbXBsZXRlZCgpO1xufSkuY2F0Y2goKGVycm9yKSA9PiB7XG4gIGNvbnNvbGUuZXJyb3IoXCJGYWlsZWQgdG8gZXhlY3V0ZSB0aGUgbWFpbiBmdW5jdGlvbiBvZiB0aGUgcGx1Z2luLlwiKTtcbiAgY29uc29sZS5lcnJvcihlcnJvcik7XG59KTtcbiJdLAogICJtYXBwaW5ncyI6ICI7Ozs7Ozs7Ozs7OztBQUFBLGdCQUlhO0FBSmI7QUFBQTtBQUFBO0FBQUEsaUJBQXVDO0FBSWhDLElBQU0sdUJBQW1CLG1DQUF1QixFQUNwRDtBQUFBLE1BQ0M7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLFFBQ0UsYUFBYTtBQUFBLFFBQ2IsTUFBTTtBQUFBLFFBQ04sYUFBYTtBQUFBLE1BQ2Y7QUFBQSxNQUNBO0FBQUEsSUFDRixFQUNDO0FBQUEsTUFDQztBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsUUFDRSxhQUFhO0FBQUEsUUFDYixNQUFNO0FBQUEsUUFDTixLQUFLO0FBQUEsUUFDTCxLQUFLO0FBQUEsUUFDTCxLQUFLO0FBQUEsUUFDTCxRQUFRLEVBQUUsS0FBSyxHQUFHLEtBQUssSUFBSSxNQUFNLEVBQUU7QUFBQSxNQUNyQztBQUFBLE1BQ0E7QUFBQSxJQUNGLEVBQ0M7QUFBQSxNQUNDO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxRQUNFLGFBQWE7QUFBQSxRQUNiLE1BQU07QUFBQSxRQUNOLFNBQVM7QUFBQSxVQUNQLEVBQUUsT0FBTyxZQUFZLGFBQWEsK0JBQStCO0FBQUEsVUFDakUsRUFBRSxPQUFPLFNBQVMsYUFBYSx3QkFBd0I7QUFBQSxRQUN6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UUFBUSx3QkFBd0I7QUFFcEUsSUFBTSxnQkFBK0I7QUFBQSxFQUNuQywyQkFBMkIsQ0FBQyxhQUFhO0FBQ3ZDLFFBQUksMEJBQTBCO0FBQzVCLFlBQU0sSUFBSSxNQUFNLDBDQUEwQztBQUFBLElBQzVEO0FBQ0EsUUFBSSxrQkFBa0I7QUFDcEIsWUFBTSxJQUFJLE1BQU0sNERBQTREO0FBQUEsSUFDOUU7QUFFQSwrQkFBMkI7QUFDM0IseUJBQXFCLHlCQUF5QixRQUFRO0FBQ3RELFdBQU87QUFBQSxFQUNUO0FBQUEsRUFDQSx3QkFBd0IsQ0FBQyxlQUFlO0FBQ3RDLFFBQUksdUJBQXVCO0FBQ3pCLFlBQU0sSUFBSSxNQUFNLHVDQUF1QztBQUFBLElBQ3pEO0FBQ0EsNEJBQXdCO0FBQ3hCLHlCQUFxQixzQkFBc0IsVUFBVTtBQUNyRCxXQUFPO0FBQUEsRUFDVDtBQUFBLEVBQ0Esc0JBQXNCLENBQUNDLHNCQUFxQjtBQUMxQyxRQUFJLHFCQUFxQjtBQUN2QixZQUFNLElBQUksTUFBTSxzQ0FBc0M7QUFBQSxJQUN4RDtBQUNBLDBCQUFzQjtBQUN0Qix5QkFBcUIsb0JBQW9CQSxpQkFBZ0I7QUFDekQsV0FBTztBQUFBLEVBQ1Q7QUFBQSxFQUNBLDRCQUE0QixDQUFDLDJCQUEyQjtBQUN0RCxRQUFJLDJCQUEyQjtBQUM3QixZQUFNLElBQUksTUFBTSw2Q0FBNkM7QUFBQSxJQUMvRDtBQUNBLGdDQUE0QjtBQUM1Qix5QkFBcUIsMEJBQTBCLHNCQUFzQjtBQUNyRSxXQUFPO0FBQUEsRUFDVDtBQUFBLEVBQ0EsbUJBQW1CLENBQUNDLG1CQUFrQjtBQUNwQyxRQUFJLGtCQUFrQjtBQUNwQixZQUFNLElBQUksTUFBTSxtQ0FBbUM7QUFBQSxJQUNyRDtBQUNBLFFBQUksMEJBQTBCO0FBQzVCLFlBQU0sSUFBSSxNQUFNLDREQUE0RDtBQUFBLElBQzlFO0FBRUEsdUJBQW1CO0FBQ25CLHlCQUFxQixpQkFBaUJBLGNBQWE7QUFDbkQsV0FBTztBQUFBLEVBQ1Q7QUFBQSxFQUNBLGVBQWUsQ0FBQyxjQUFjO0FBQzVCLFFBQUksY0FBYztBQUNoQixZQUFNLElBQUksTUFBTSw4QkFBOEI7QUFBQSxJQUNoRDtBQUVBLG1CQUFlO0FBQ2YseUJBQXFCLGFBQWEsU0FBUztBQUMzQyxXQUFPO0FBQUEsRUFDVDtBQUNGO0FBRUEsd0RBQTRCLEtBQUssT0FBTUMsWUFBVTtBQUMvQyxTQUFPLE1BQU1BLFFBQU8sS0FBSyxhQUFhO0FBQ3hDLENBQUMsRUFBRSxLQUFLLE1BQU07QUFDWix1QkFBcUIsY0FBYztBQUNyQyxDQUFDLEVBQUUsTUFBTSxDQUFDLFVBQVU7QUFDbEIsVUFBUSxNQUFNLG9EQUFvRDtBQUNsRSxVQUFRLE1BQU0sS0FBSztBQUNyQixDQUFDOyIsCiAgIm5hbWVzIjogWyJpbXBvcnRfc2RrIiwgImltcG9ydF9zZGsiLCAiY29uZmlnU2NoZW1hdGljcyIsICJ0b29sc1Byb3ZpZGVyIiwgIm1vZHVsZSJdCn0K
