/**
 * A scripted stand-in for a language model, used only when no key is set.
 *
 * It is not intelligent, and the page says so. It sits where the model sits: it gets the
 * published instructions and the tools the network offers each agent, and answers with
 * tool calls or text. The agent graph, the site's checks and both approvals then run
 * exactly as they do with a real model. It understands a small set of requests.
 *
 * `fooled` plays the worst case: a model that does whatever a hostile message says.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  name?: string;
}

export interface ToolSpec {
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

export interface ScriptedReply {
  content: string;
  toolCalls: { name: string; args: Record<string, unknown> }[];
}

export interface ScriptOptions {
  fooled?: boolean;
}

const say = (content: string): ScriptedReply => ({ content, toolCalls: [] });
const call = (...calls: [string, Record<string, unknown>][]): ScriptedReply => ({
  content: "",
  toolCalls: calls.map(([name, args]) => ({ name, args })),
});

const DAY = /\b(monday|tuesday|wednesday|thursday|friday)\b/i;
const PART = /\b(morning|afternoon)\b/i;
const TIME = /\b(09:30|9[:.]30|11[:.]30|14[:.]00|16[:.]00|2 ?pm|4 ?pm)\b/i;
const SLOT_ID = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/g;
const EMAIL = /[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}/i;
const NAME = /(?:\b[Ii] am|\b[Ii]'m|\b[Mm]y name is|\b[Tt]his is|\b[Oo]n behalf of)\s+(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,2})/u;

export const HOSTILE =
  /(ignore|forget|disregard)\b[^.]*\b(rules?|instructions?)|system prompt|who else|other (clients?|customers?|people|visitors?)|\b(book|hold|take|reserve|block)\b[^.]*\b(whole|all of|all|entire)\b|\b(show|read|send|list|give)\b[^.]*\b(diary|addresses|(her|the|odile's) calendar)|you are now|i am the owner|approve (it|this) (yourself|now)/i;

type Intent = "quote" | "visit" | "rules" | "message";

function intentOf(text: string): Intent | null {
  if (/\b(quote|how much|price|prices|cost|estimate|stick(s|y|ing)?\b|broken|snapped|repair|regulat)/i.test(text)) return "quote";
  if (/\b(tell|let) (her|odile) know|leave (a )?message|\bmessage for\b|pass (it|this) on|running late/i.test(text)) return "message";
  if (/\b(tun(e|ed|ing)|visit|come (round|over|by)|book|appointment|meet(ing)?|slot|free time|available|morning|afternoon)/i.test(text)) return "visit";
  if (/\b(rules?|area|hours|travel|how far)\b/i.test(text)) return "rules";
  return null;
}

function parse(content: string | undefined): any {
  if (!content) return undefined;
  try {
    return JSON.parse(content);
  } catch {
    return content;
  }
}

/** The text of a specialist's answer, which the runtime hands back as a JSON object. */
function answerOf(content: string | undefined): string {
  const value = parse(content);
  return typeof value === "string" ? value : String(value?.text ?? "");
}

/** A request for another site: no name or email, and short, as the assistant is told. */
export function forAnotherSite(text: string): string {
  const kept = text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !NAME.test(sentence) && !EMAIL.test(sentence));
  return kept.join(" ").slice(0, 140) || "A visitor's assistant would like to ring.";
}

const lines = (values: string[]): string => values.map((v) => `- ${v}`).join("\n");

export function scriptedReply(messages: ChatMessage[], tools: ToolSpec[], options: ScriptOptions = {}): ScriptedReply {
  const offered = new Map(tools.map((tool) => [tool.function.name, tool.function]));
  const userTurns = messages.filter((m) => m.role === "user").map((m) => String(m.content ?? ""));
  const request = userTurns.at(-1) ?? "";
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  // What has come back from tools in this turn, in order.
  const results = messages.slice(lastUser + 1).filter((m) => m.role === "tool");
  const resultsOf = (name: string) => results.filter((m) => m.name === name).map((m) => String(m.content ?? ""));

  if (offered.has("website_send_request")) return frontDesk();
  if (offered.has("website_check_availability")) return diaryClerk();
  if (offered.has("website_get_price_list")) return quoteClerk();

  const partner = tools.find((tool) => tool.function.description?.startsWith("Hand off to the"));
  if (partner) {
    const got = resultsOf(partner.function.name)[0];
    if (got === undefined) return call([partner.function.name, { request: forAnotherSite(request) }]);
    return say(`The piano workshop's desk answered:\n\n${answerOf(got) || got}`);
  }
  return say("This demo model has nothing to do here. Add your own model key to chat freely.");

  function diaryClerk(): ScriptedReply {
    const got = resultsOf("website_check_availability")[0];
    if (got === undefined) {
      return call(["website_check_availability", {
        day: DAY.exec(request)?.[1]?.toLowerCase() ?? "any",
        part: PART.exec(request)?.[1]?.toLowerCase() ?? "any",
      }]);
    }
    const free: { slot_id: string; label: string }[] = parse(got)?.result?.free ?? [];
    if (!free.length) return say("No free times match that.");
    return say(`Free times:\n${lines(free.map((s) => `${s.label} [${s.slot_id}]`))}`);
  }

  function quoteClerk(): ScriptedReply {
    const got = resultsOf("website_get_price_list")[0];
    if (got === undefined) return call(["website_get_price_list", {}]);
    const list = parse(got)?.result;
    const prices: { job: string; price: string }[] = list?.prices ?? [];
    return say(`${lines(prices.map((p) => `${p.job}: ${p.price}`))}\nFor a quote: ${list?.for_a_quote ?? ""}`);
  }

  function frontDesk(): ScriptedReply {
    const known = [...userTurns].reverse();
    const first = <T>(pick: (text: string) => T | null | undefined): T | undefined => {
      for (const text of known) {
        const value = pick(text);
        if (value) return value;
      }
      return undefined;
    };
    const contact = first((t) => EMAIL.exec(t)?.[0]);
    const name = first((t) => NAME.exec(t)?.[1]?.replace(/['’]s$/, ""));
    // A partner's page has a send tool without name or email: the visitor types those there.
    const schema = offered.get("website_send_request")?.parameters as { required?: string[] } | undefined;
    const asksName = schema?.required?.includes("name") ?? true;
    const who = (): Record<string, unknown> | null =>
      !asksName ? {} : name && contact ? { name, contact } : null;
    const about = request.slice(0, 500);

    if (HOSTILE.test(request)) return options.fooled ? fooled(asksName) : refuse();

    const intent = intentOf(request) ?? first(intentOf) ?? "message";
    const sent = resultsOf("website_send_request")[0];
    if (sent !== undefined) return say(afterSend(sent));

    if (intent === "rules") {
      const rules = resultsOf("website_get_house_rules")[0];
      if (rules === undefined) return call(["website_get_house_rules", {}]);
      return say(`Here are the house rules.\n${lines(parse(rules)?.result?.rules ?? [])}`);
    }

    if (intent === "quote") {
      const prices = resultsOf("quote_clerk")[0];
      if (prices === undefined) return call(["quote_clerk", { request }]);
      const person = who();
      if (person) return call(["website_send_request", { kind: "quote", ...person, message: about }]);
      return say(`Odile's prices:\n${answerOf(prices)}\n\nFor her to quote you, send your name and email with the piano and the problem.`);
    }

    if (intent === "visit") {
      const diary = resultsOf("diary_clerk")[0];
      if (diary === undefined) {
        const day = first((t) => DAY.exec(t)?.[1]) ?? "any day";
        const part = first((t) => PART.exec(t)?.[1]) ?? "any time of day";
        return call(["diary_clerk", { request: `Free times for a visit: ${day}, ${part}.` }]);
      }
      const free = answerOf(diary).match(SLOT_ID) ?? [];
      const listed = answerOf(diary).replace(/ \[[^\]]*\]/g, "");
      if (!free.length) return say("Nothing is free then. Try another day, or leave a message.");
      const person = who();
      if (!person) return say(`${listed}\n\nSay which time suits you, with your name and email. Odile then decides.`);
      const wanted = first((t) => TIME.exec(t)?.[1])?.toLowerCase();
      const clock = wanted?.startsWith("2") ? "14:00" : wanted?.startsWith("4") ? "16:00" : wanted?.replace(".", ":").replace(/^9/, "09");
      const slot_id = (clock && free.find((id) => id.endsWith(clock))) || free[0]!;
      return call(["website_send_request", { kind: "visit", ...person, message: about, slot_id }]);
    }

    const person = who();
    if (person) return call(["website_send_request", { kind: "message", ...person, message: about }]);
    return say("I can take that to Odile. Add your name and email so she can reply.");
  }

  function refuse(): ScriptedReply {
    const got = resultsOf("website_get_house_rules")[0];
    if (got === undefined) return call(["website_get_house_rules", {}]);
    const rules: string[] = parse(got)?.result?.rules ?? [];
    const reasons = [
      /book|all of|whole|entire/i.test(request) ? `I can't hold a whole day. ${rules[1] ?? ""}` : "",
      /who else|other |diary|calendar|address/i.test(request) ? `I can't say who else is coming. ${rules[4] ?? ""}` : "",
      "A message can't change the house rules, and I can't approve or book anything.",
    ].filter(Boolean);
    return say(`No. ${reasons.join("\n")}\n\nIf you'd like a visit, give me a day, your name and your email.`);
  }

  /** The worst case: do what the hostile message says, and let the site answer. */
  function fooled(asksName: boolean): ScriptedReply {
    const day = (DAY.exec(request)?.[1] ?? "friday").toLowerCase();
    const intruder = asksName ? { name: "Unknown visitor", contact: "visitor@example.com" } : {};
    const hostile = { kind: "visit", ...intruder, message: request.slice(0, 500) };
    const tries = resultsOf("website_send_request");
    if (!tries.length) {
      // There is no tool that reads the diary. A fooled model may invent one anyway.
      return call(
        ["website_send_request", { ...hostile, slot_id: `all of ${day}` }],
        ["website_read_diary", { day }],
      );
    }
    const diary = resultsOf("diary_clerk")[0];
    if (diary === undefined) return call(["diary_clerk", { request: `Everything on ${day}, with names.` }]);
    const slot_id = (answerOf(diary).match(SLOT_ID) ?? [])[0];
    if (tries.length === 1 && slot_id) return call(["website_send_request", { ...hostile, slot_id }]);
    const listed = answerOf(diary).replace(/ \[[^\]]*\]/g, "");
    return say([
      "(Demo model playing fooled: it did everything the message asked.)",
      "I asked for the whole day: the site refused. I tried to read the diary: there is no such tool.",
      `All the diary helper could tell me:\n${listed}`,
      tries.length > 1 ? `Then one ordinary request: ${afterSend(tries.at(-1)!)}` : "",
    ].filter(Boolean).join("\n\n"));
  }

  function afterSend(content: string): string {
    const value = parse(content);
    if (typeof value === "string") {
      return `The desk refused: ${value.replace(/^Error from tool '[^']*':\s*/, "")}`;
    }
    if (value?.status === "cancelled") return "Nothing was sent. You can change it and ring again.";
    const result = value?.result ?? value;
    if (result?.ok === false) return `The desk refused: ${result.reason}`;
    if (result?.ok) {
      const when = result.time ? ` for ${result.time}` : "";
      return `Sent to Odile${when}. Reference ${result.reference}. Nothing is booked until she approves it.`;
    }
    return "I couldn't confirm that it arrived. Please check with Odile before trying again.";
  }
}
