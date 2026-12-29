/**
 * What an agent on ANOTHER website may do at this desk (spec section 3.2, the site's
 * action bridge).
 *
 * Reads run in a hidden frame on this origin and return public facts and free times.
 * The one write opens a window on this site, where the visitor types their own name and
 * email and presses Send. The other site's agent never sees those, and Odile still has to
 * approve. It is open to every origin on purpose: anyone may ring a doorbell, and it
 * takes two people before anything happens.
 */
import { readActions, sendResult } from "../actions.ts";
import type { ActionDefinition } from "../actions.ts";
import { desk } from "../desk.ts";
import { shortHash } from "../../packages/gate/src/index.ts";
import { KINDS, LIMITS } from "../rules.ts";
import type { DeskRequest, Kind } from "../rules.ts";

const EVERY_SITE = ["*"];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function field(label: string, input: HTMLInputElement | HTMLTextAreaElement): HTMLElement {
  const wrap = element("label", "", "field");
  wrap.append(element("span", label), input);
  return wrap;
}

const hostOf = (origin: string | undefined): string => {
  try {
    return new URL(origin ?? "").host;
  } catch {
    return "another site";
  }
};

/** Show what would be sent and take the visitor's own details. */
function sendInWindow(args: Record<string, unknown>, context?: { callerOrigin?: string }): unknown {
  const kind = args.kind as Kind;
  const message = String(args.message ?? "");
  const slot_id = typeof args.slot_id === "string" && args.slot_id ? args.slot_id : undefined;
  const caller = hostOf(context?.callerOrigin);
  // Refuse before showing a form, using stand-in details that pass.
  const early = desk.check({ kind, message, slot_id, name: "Visitor", contact: "window-pre-check@example.com" });
  if (!early.ok) return early;

  return new Promise((resolve) => {
    const style = element("link");
    style.rel = "stylesheet";
    style.href = new URL("../../../styles.css", import.meta.url).href;
    document.head.append(style);
    document.title = "Send to Odile";

    const name = element("input");
    name.required = true;
    name.maxLength = LIMITS.name;
    name.autocomplete = "name";
    const contact = element("input");
    contact.type = "email";
    contact.required = true;
    contact.maxLength = LIMITS.contact;
    contact.autocomplete = "email";

    const error = element("p", "", "form-error");
    error.setAttribute("role", "alert");
    const review = element("button", "Review", "primary");
    review.type = "submit";
    const send = element("button", "Send to Odile", "primary");
    send.type = "button";
    send.hidden = true;
    const cancel = element("button", "Cancel", "quiet");
    cancel.type = "button";
    const row = element("div", "", "row");
    row.append(review, send, cancel);
    const exact = element("p", "", "fingerprint");

    const form = element("form", "", "slip");
    form.append(
      element("h1", "Ring Odile's doorbell"),
      element("p", `The assistant on ${caller} wants to leave this with Ferrand Piano Workshop. Nothing is booked until Odile approves it.`),
      element("p", slot_id ? `A ${kind} for ${desk.labelFor(slot_id)}` : `A ${kind}`, "slip-title"),
      element("blockquote", message),
      field("Your name", name),
      field("Your email", contact),
      exact,
      error,
      row,
    );
    const box = element("main", "", "window");
    box.append(form);
    document.body.append(box);
    name.focus();

    let settled = false;
    let draft: { id: string; hash: string; request: DeskRequest } | null = null;
    const finish = (note: string, result: unknown): void => {
      if (settled) return;
      settled = true;
      box.replaceChildren(element("p", note, "slip"));
      resolve(result);
    };
    const say = (problem: unknown): void => {
      error.textContent = problem instanceof Error ? problem.message : String(problem);
    };
    const unreview = (): void => {
      if (draft) desk.dropDraft(draft.id);
      draft = null;
      exact.textContent = "";
      send.hidden = true;
      review.hidden = false;
    };

    name.addEventListener("input", unreview);
    contact.addEventListener("input", unreview);
    cancel.addEventListener("click", () => {
      unreview();
      finish("Nothing was sent.", { ok: false, reason: "The visitor cancelled in the workshop's window." });
    });
    // Step one: draft exactly what would be sent and show its fingerprint.
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      unreview();
      error.textContent = "";
      const request: DeskRequest = {
        kind,
        name: name.value.trim(),
        contact: contact.value.trim(),
        message,
        ...(slot_id ? { slot_id } : {}),
      };
      const checked = desk.check(request);
      if (!checked.ok) return say(checked.reason);
      const proposal = await desk.draft(request);
      draft = { id: proposal.id, hash: proposal.hash, request };
      exact.textContent = `From ${request.name}, ${request.contact}. Fingerprint ${shortHash(proposal.hash)}.`;
      review.hidden = true;
      send.hidden = false;
      send.focus();
    });
    // Step two: the press that approves that draft.
    send.addEventListener("click", async (event) => {
      if (!draft || settled) return;
      const { id, hash, request } = draft;
      try {
        await desk.confirmSend(id, hash, event);
        const sent = await desk.send(request, caller);
        if (sent.ok) finish("Sent. Odile will decide, and reply to your email.", sendResult(desk, request, sent));
        else say(sent.reason);
      } catch (problem) {
        say(problem);
      }
    });
  });
}

export function registerActions(actions: { register(definition: ActionDefinition): void }): void {
  for (const action of readActions(desk)) {
    actions.register({ ...action, availability: "bridge", callerOrigins: EVERY_SITE });
  }
  actions.register({
    name: "send_request",
    description: "Leave one request (a message, a visit or a quote) at the workshop. A window opens on the workshop's site, where the visitor types their own name and email and presses Send, so never ask for them. It books nothing: the owner decides later.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    confirmsInWindow: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "message"],
      properties: {
        kind: { type: "string", enum: [...KINDS], description: "message, visit or quote." },
        message: { type: "string", minLength: 1, maxLength: LIMITS.message, description: "What it is about." },
        slot_id: { type: "string", maxLength: 40, description: "For a visit only: a slot_id from check_availability." },
      },
    },
    execute: sendInWindow,
  });
}
