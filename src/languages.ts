/**
 * The one call Doorbell makes to another site: Lingo Bridge translates the public house rules.
 *
 * The text that leaves is built here from constants, so nothing a visitor or a model wrote can
 * be in it. The runtime checks the manifest's allowed_peers, the page asks the visitor, and
 * only then is the partner's published network fetched. Its answer is returned as plain text
 * for display and goes nowhere else.
 */
import { BUSINESS, HOUSE_RULES, UNPRINTABLE } from "./rules.ts";

export const LINGO = {
  name: "Lingo Bridge",
  folder: "https://lingo-bridge-271272218381.us-central1.run.app",
  host: "lingo-bridge-271272218381.us-central1.run.app",
  network: "lingo_bridge",
  url: "https://lingo-bridge-271272218381.us-central1.run.app/lingo_bridge",
} as const;

export const LANGUAGES = ["Spanish", "French", "German", "Hindi", "Japanese", "Chinese"] as const;
export type Language = (typeof LANGUAGES)[number];

const OWNER_FIRST_NAME = BUSINESS.owner.split(" ")[0]!;

/** The house rules with no person's name in them. */
export const SHARED_RULES: readonly string[] = HOUSE_RULES.map((rule) =>
  rule.replaceAll(OWNER_FIRST_NAME, "the owner").replace(/^the/, "The"),
);

export function requestFor(language: Language): string {
  if (!LANGUAGES.includes(language)) throw new Error("Pick a language from the list.");
  return [
    `Translate these house rules of a small business into ${language}. Keep numbers and the place name as written.`,
    ...SHARED_RULES.map((rule) => `- ${rule}`),
  ].join("\n");
}

/**
 * Is this the call the visitor asked for? The page says yes to that one and to nothing else.
 */
export function isAskedCall(info: { peerOrigin: string; requestText?: string }, asked: string | null): boolean {
  return asked !== null && info.peerOrigin === LINGO.host && info.requestText === asked;
}

type AgentSpec = { instructions?: unknown; class?: unknown; toolbox?: unknown; tools?: unknown[]; max_steps?: number };

/** The parts of the runtime's engine that a partner call uses. */
export interface PeerEngine {
  actions: { remoteLoads?: Map<string, Promise<unknown>> };
  requestConsent(info: { kind: "network"; peerLabel: string; peerOrigin: string; requestText: string }): Promise<string>;
  resolveRemote(url: string, chain: string[]): Promise<{
    network: { specMap: Map<string, AgentSpec> };
    invoke(
      request: { user_message: { type: string; text: string }; sly_data: Record<string, never> },
      options: { composition: Composition },
    ): Promise<{ result: { text?: unknown } }>;
  }>;
}

/**
 * Leave a partner's network nothing but its own plain agents. Its other tools would run in
 * this visitor's browser without a question: a URL tool can reach the visitor's own machine,
 * and a second network on the partner's site needs no consent.
 */
export function keepOnlyAgents(specs: Map<string, AgentSpec>): void {
  const plain = (ref: unknown): boolean => {
    const spec = typeof ref === "string" ? specs.get(ref) : undefined;
    return Boolean(spec?.instructions) && !spec?.class && !spec?.toolbox;
  };
  for (const spec of specs.values()) {
    spec.tools = (spec.tools ?? []).filter(plain);
    // With 4 agent turns at most, this is 12 model calls at the very worst.
    spec.max_steps = 3;
  }
}

/** The runtime's limits for one message. A limit left out is no limit at all. */
function limits(signal: AbortSignal, timeoutMs: number) {
  return {
    remoteCalls: 0,
    maxRemoteCalls: 0,
    maxCallsPerPeer: 0,
    peerCalls: new Map<string, number>(),
    agentCalls: 0,
    maxAgentCalls: 4,
    deadline: Date.now() + timeoutMs,
    // Stops the partner's model calls, which are paid for with the visitor's key.
    clock: { signal, isUp: () => signal.aborted, pause() {}, resume() {} },
  };
}
type Composition = ReturnType<typeof limits>;

export type Translation = { status: "declined" } | { status: "failed" } | { status: "answered"; text: string };

const ANSWER_LIMIT = 3000;

export async function askLingo(engine: PeerEngine, language: Language, timeoutMs = 60_000): Promise<Translation> {
  const text = requestFor(language);
  const decision = await engine.requestConsent({
    kind: "network",
    peerLabel: LINGO.name,
    peerOrigin: LINGO.host,
    requestText: text,
  });
  if (decision !== "allow") return { status: "declined" };

  // Take their published agents only. Marking their page actions as loaded stops the
  // runtime from framing their site or running its scripts.
  engine.actions.remoteLoads ??= new Map();
  engine.actions.remoteLoads.set(`${LINGO.folder}::${LINGO.network}`, Promise.resolve());

  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stop.abort(new Error("timed out"));
      reject(stop.signal.reason);
    }, timeoutMs);
  });
  const answer = async (): Promise<string> => {
    const session = await engine.resolveRemote(LINGO.url, []);
    stop.signal.throwIfAborted();
    keepOnlyAgents(session.network.specMap);
    const { result } = await session.invoke(
      { user_message: { type: "HUMAN", text }, sly_data: {} },
      { composition: limits(stop.signal, timeoutMs) },
    );
    return typeof result.text === "string" ? result.text : "";
  };
  try {
    const raw = await Promise.race([answer(), late]);
    const clean = raw.replace(new RegExp(UNPRINTABLE, "g"), "").trim().slice(0, ANSWER_LIMIT);
    return clean ? { status: "answered", text: clean } : { status: "failed" };
  } catch (error) {
    console.warn("Lingo Bridge did not answer:", error);
    return { status: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
