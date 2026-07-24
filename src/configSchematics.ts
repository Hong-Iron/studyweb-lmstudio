import { createConfigSchematics } from "@lmstudio/sdk";

// Per-chat configuration, editable in the LM Studio GUI. Keeping the backend
// URL here is what makes the plugin port/host-flexible — no code edits needed.
export const configSchematics = createConfigSchematics()
  .field(
    "studywebUrl",
    "string",
    {
      displayName: "studyweb backend URL",
      hint: "Where `studyweb serve` is running. Change host/port here if you use a different one.",
      placeholder: "http://localhost:8787",
    },
    "http://localhost:8787",
  )
  .field(
    "maxResults",
    "numeric",
    {
      displayName: "Default max results",
      hint: "How many sources web_search returns by default.",
      int: true,
      min: 1,
      max: 15,
      slider: { min: 1, max: 15, step: 1 },
    },
    5,
  )
  .field(
    "searchDepth",
    "select",
    {
      displayName: "Search depth",
      hint: "'advanced' fetches & ranks page content (better answers); 'basic' is snippet-only (faster).",
      options: [
        { value: "advanced", displayName: "Advanced (read & rank pages)" },
        { value: "basic", displayName: "Basic (snippets only)" },
      ],
    },
    "advanced",
  )
  .field(
    "requestTimeout",
    "numeric",
    {
      displayName: "Request timeout (seconds)",
      hint: "Max time to wait for a studyweb backend call. Advanced RAG/crawl can be slow; snippet-only search is fast.",
      int: true,
      min: 5,
      max: 600,
      slider: { min: 5, max: 300, step: 5 },
    },
    90,
  )
  .field(
    "apiKey",
    "string",
    {
      displayName: "studyweb API key (optional)",
      hint: "Only needed if the backend was started with STUDYWEB_API_KEY set.",
      isProtected: true,
    },
    "",
  )
  .build();
