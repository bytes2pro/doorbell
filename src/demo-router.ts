/**
 * Lets the unchanged runtime talk to the scripted model, and keeps a copy of every model
 * request body so the page can show exactly what a model was sent.
 *
 * It wraps fetch. Requests to the demo router never leave the page. Every other request
 * goes on untouched. Only bodies are kept, never headers, so no key is ever stored here.
 */
import { scriptedReply } from "./demo-model.ts";
import type { ScriptOptions } from "./demo-model.ts";

export const DEMO_ROUTER = "browser://doorbell-demo";
export const DEMO_MODEL = "doorbell-scripted-demo";

export interface SentToModel {
  to: string;
  body: { model: string; messages: unknown[]; tools?: unknown[] };
}

export interface RouterOptions {
  script?: () => ScriptOptions;
  onRequest?: (sent: SentToModel) => void;
  /** A short pause per step, so a person can follow what happens. */
  delayMs?: number;
}

export function installModelTap(options: RouterOptions = {}): () => void {
  const real = globalThis.fetch.bind(globalThis);
  let sequence = 0;

  async function tapped(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.endsWith("/chat/completions") || typeof init?.body !== "string") return real(input, init);
    const body = JSON.parse(init.body);
    const demo = url.startsWith(`${DEMO_ROUTER}/`);
    options.onRequest?.({ to: demo ? "the demo model in this page" : new URL(url).host, body });
    if (!demo) return real(input, init);

    await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
    init.signal?.throwIfAborted();
    const reply = scriptedReply(body.messages, body.tools ?? [], options.script?.() ?? {});
    const delta = reply.toolCalls.length
      ? {
          tool_calls: reply.toolCalls.map((tool, index) => ({
            index,
            id: `demo_${++sequence}`,
            type: "function",
            function: { name: tool.name, arguments: JSON.stringify(tool.args) },
          })),
        }
      : { content: reply.content };
    const chunk = {
      model: DEMO_MODEL,
      choices: [{ delta, finish_reason: reply.toolCalls.length ? "tool_calls" : "stop" }],
    };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream", "X-Nsdeploy-LLM-Route": "mock" },
    });
  }

  globalThis.fetch = tapped as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}
