/** The conversation at the door. */
import { element } from "./dom.ts";

export type Entry = "visitor" | "desk" | "refused" | "sent" | "decided" | "error";

const WHO: Record<Entry, string> = {
  visitor: "At the door",
  desk: "The desk",
  refused: "Refused by the site's rules",
  sent: "In Odile's tray",
  decided: "From Odile",
  error: "Something went wrong",
};

export function createThread(list: HTMLElement) {
  return {
    add(kind: Entry, text: string, note = ""): HTMLElement {
      list.querySelector(".empty")?.remove();
      const item = element("li", { className: kind }, [
        element("p", { className: "who", text: WHO[kind] }),
        element("p", { className: "say", text }),
      ]);
      if (note) item.append(element("p", { className: "trail", text: note }));
      list.append(item);
      list.scrollTo({ top: list.scrollHeight });
      return item;
    },
    clear(emptyText: string): void {
      list.replaceChildren(element("li", { className: "empty", text: emptyText }));
    },
  };
}
