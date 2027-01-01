/** "House rules in another language": the visitor's yes, and Lingo Bridge's words kept apart. */
import { askLingo, isAskedCall, LANGUAGES, LINGO, requestFor } from "../languages.ts";
import type { Language, PeerEngine } from "../languages.ts";
import { HOUSE_RULES } from "../rules.ts";
import { byId, element } from "./dom.ts";

interface ConsentInfo {
  peerOrigin: string;
  requestText?: string;
}

export interface LanguagesPanel {
  /** Give the panel the engine in use, or null while there is none. */
  use(engine: PeerEngine | null, model: string | null): void;
  /** The engine's consent hook. Only the exact call the visitor asked for gets a card. */
  consent(info: ConsentInfo): Promise<string>;
}

export function mountLanguages(): LanguagesPanel {
  const select = byId<HTMLSelectElement>("language");
  const ask = byId<HTMLButtonElement>("translate");
  const status = byId("lingo-status");
  const figure = byId("lingo-answer");
  const dialog = byId<HTMLDialogElement>("lingo-dialog");
  const yes = byId<HTMLButtonElement>("lingo-yes");

  let engine: PeerEngine | null = null;
  let model: string | null = null;
  let expected: string | null = null;
  let answer: ((decision: "allow" | "decline") => void) | null = null;

  byId("rules").replaceChildren(...HOUSE_RULES.map((rule) => element("li", { text: rule })));
  for (const language of LANGUAGES) select.append(element("option", { text: language, attrs: { value: language } }));

  function settle(decision: "allow" | "decline"): void {
    const resolve = answer;
    answer = null;
    if (dialog.open) dialog.close();
    resolve?.(decision);
  }
  byId("lingo-no").addEventListener("click", () => settle("decline"));
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    settle("decline");
  });
  yes.addEventListener("click", (event) => {
    // A person's press, not a script's.
    if (event.isTrusted) settle("allow");
  });

  ask.addEventListener("click", async () => {
    if (!engine) return;
    const language = select.value as Language;
    expected = requestFor(language);
    ask.disabled = true;
    figure.hidden = true;
    status.textContent = "";
    const result = await askLingo(engine, language).catch(() => ({ status: "failed" as const }));
    expected = null;
    settle("decline");
    ask.disabled = !engine;
    if (result.status === "declined") status.textContent = "Nothing was sent.";
    if (result.status === "failed") {
      status.textContent = `${LINGO.name} did not answer. The English rules above still hold, and the desk works as before.`;
    }
    if (result.status === "answered") {
      byId("lingo-text").textContent = result.text;
      figure.hidden = false;
    }
  });

  return {
    use(next, name) {
      settle("decline");
      engine = next;
      model = name;
      ask.disabled = !next;
    },
    consent(info) {
      // Anything else, such as a partner's own partner, is turned down without a card.
      if (!isAskedCall(info, expected)) return Promise.resolve("decline");
      expected = null;
      byId("lingo-sent").textContent = info.requestText!;
      byId("lingo-model").textContent = model
        ? `Their agents then run in this tab on your model (${model}), with your key, so that provider receives the text above.`
        : "The scripted demo model cannot translate. Add your own key under “Use your own key”, then ask again. Nothing will be sent now.";
      yes.disabled = !model;
      return new Promise((resolve) => {
        answer = resolve;
        dialog.showModal();
        byId("lingo-no").focus();
      });
    },
  };
}
