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
 * Is this the call the visitor asked for? A partner's agents can ask to contact others, or
 * to contact the same site again with other words. Both are turned down.
 */
export function isAskedCall(info: { peerOrigin: string; requestText?: string }, asked: string | null): boolean {
  return asked !== null && info.peerOrigin === LINGO.host && info.requestText === asked;
}

/** The parts of the runtime's engine that a partner call uses. */
export interface PeerEngine {
  actions: { remoteLoads?: Map<string, Promise<unknown>> };
  requestConsent(info: { kind: "network"; peerLabel: string; peerOrigin: string; requestText: string }): Promise<string>;
  resolveRemote(url: string, chain: string[]): Promise<{
    invoke(
      request: { user_message: { type: string; text: string }; sly_data: Record<string, never> },
      options: { composition: { remoteCalls: number; peerCalls: Map<string, number> } },
    ): Promise<{ result: { text?: unknown } }>;
  }>;
}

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

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
  });
  const answer = async (): Promise<string> => {
    const session = await engine.resolveRemote(LINGO.url, []);
    const { result } = await session.invoke(
      { user_message: { type: "HUMAN", text }, sly_data: {} },
      { composition: { remoteCalls: 0, peerCalls: new Map() } },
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
