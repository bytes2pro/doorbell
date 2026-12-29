/**
 * The model providers a visitor can bring a key for. The page's Content-Security-Policy
 * allows connections to these hosts and no others.
 */
export interface Provider {
  id: string;
  label: string;
  router: string;
  model: string;
  keyHint: string;
}

export const PROVIDERS: readonly Provider[] = [
  { id: "otari", label: "Otari", router: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", keyHint: "otk_..." },
  { id: "otari-eu", label: "Otari (EU)", router: "https://eu.api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", keyHint: "otk_v1_eu_..." },
  { id: "openai", label: "OpenAI", router: "https://api.openai.com/v1", model: "gpt-4.1-mini", keyHint: "sk-..." },
  { id: "openrouter", label: "OpenRouter", router: "https://openrouter.ai/api/v1", model: "anthropic/claude-haiku-5.5", keyHint: "sk-or-..." },
  { id: "anthropic", label: "Anthropic", router: "https://api.anthropic.com/v1", model: "claude-haiku-4-5", keyHint: "sk-ant-..." },
  { id: "gemini", label: "Google Gemini", router: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash", keyHint: "AIza..." },
  { id: "local", label: "On this computer", router: "http://127.0.0.1:11434/v1", model: "gemma4:e4b", keyHint: "any text" },
];

export const providerById = (id: string): Provider => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!;

/** Guess the provider from the key's prefix, so a key is not sent to the wrong company. */
export function providerForKey(key: string): Provider | null {
  const prefixes: [RegExp, string][] = [
    [/^otk_v1_eu_/, "otari-eu"],
    [/^otk_/, "otari"],
    [/^sk-or-/, "openrouter"],
    [/^sk-ant-/, "anthropic"],
    [/^sk-/, "openai"],
    [/^(AIza|AQ\.)/, "gemini"],
  ];
  const found = prefixes.find(([pattern]) => pattern.test(key.trim()));
  return found ? providerById(found[1]) : null;
}
