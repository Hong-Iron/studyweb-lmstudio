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
  // ---- external model providers -----------------------------------------
  // The chat model here is LM Studio's own. These settings decide which model
  // the *backend* uses when a tool needs one: the `ask_expert` hand-off and
  // (optionally) structured extraction. Provider API keys live in the
  // environment of `studyweb serve` — never in this plugin — so nothing
  // secret is stored in LM Studio.
  .field(
    "modelProvider",
    "select",
    {
      displayName: "External model provider",
      hint: "Which model the backend uses for ask_expert (and cloud extraction). " +
        "Keys come from the environment of `studyweb serve`: OPENAI_API_KEY, " +
        "ANTHROPIC_API_KEY, NVIDIA_API_KEY.",
      options: [
        { value: "auto", displayName: "Backend default (STUDYWEB_PROVIDER_LLM)" },
        { value: "lmstudio", displayName: "LM Studio — local, free" },
        { value: "openai", displayName: "OpenAI" },
        { value: "anthropic", displayName: "Claude (Anthropic API)" },
        { value: "nvidia", displayName: "NVIDIA NIM" },
        { value: "claude-code", displayName: "Claude Code CLI" },
        { value: "custom", displayName: "Custom OpenAI-compatible" },
      ],
    },
    "auto",
  )
  .field(
    "modelName",
    "string",
    {
      displayName: "External model (optional)",
      hint: "Model id for that provider, e.g. claude-opus-5 or gpt-4o-mini. " +
        "Empty uses the provider's default.",
      placeholder: "provider default",
    },
    "",
  )
  .field(
    "enableExpert",
    "boolean",
    {
      displayName: "Enable ask_expert tool",
      hint: "Lets the local model hand a hard question to the external provider, " +
        "which researches it with the same web tools and reports back. Costs money " +
        "on a paid provider.",
    },
    true,
  )
  .field(
    "expertMaxSteps",
    "numeric",
    {
      displayName: "ask_expert tool rounds",
      hint: "How many web-tool rounds the external model may take per hand-off. " +
        "More rounds = better research, more tokens.",
      int: true,
      min: 1,
      max: 12,
      slider: { min: 1, max: 12, step: 1 },
    },
    4,
  )
  .field(
    "cloudExtract",
    "boolean",
    {
      displayName: "Use the external model for extract_data",
      hint: "On: structured extraction from messy pages uses the provider above " +
        "instead of the backend's default model. Off: backend default (usually local).",
    },
    false,
  )
  .field(
    "showUsage",
    "boolean",
    {
      displayName: "Report token usage and cost",
      hint: "Shows tokens and USD for each external model call in the tool status " +
        "line, plus a running total for this chat.",
    },
    true,
  )
  .build();
