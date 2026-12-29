/** The owner's side: the tray of requests and the diary, private details included. */
import { shortHash } from "../../packages/gate/src/index.ts";
import type { Proposal } from "../../packages/gate/src/index.ts";
import { SLOT_STARTS } from "../diary.ts";
import type { Decision, Desk } from "../desk.ts";
import { calendarFile } from "../ics.ts";
import { button, byId, element } from "./dom.ts";

const KIND_TITLE = { visit: "Visit", quote: "Quote request", message: "Message" } as const;

export function mountWorkshop(desk: Desk) {
  const tray = byId("tray");
  const decided = byId("decided");
  const diary = byId("diary");
  const count = byId("count");
  const problems = new Map<string, string>();
  const links: string[] = [];

  async function approve(proposal: Proposal, event: MouseEvent): Promise<void> {
    // desk.approve reaches the gate before any await, while this click is still live.
    const approval = desk.approve(proposal.id, proposal.hash, event);
    try {
      await approval;
      problems.delete(proposal.id);
      byId("tray-title").focus();
    } catch (error) {
      problems.set(proposal.id, error instanceof Error ? error.message : String(error));
      render();
    }
  }

  function slip(proposal: Proposal): HTMLElement {
    const item = desk.itemOf(proposal);
    const card = element("article", { className: "slip", attrs: { "data-kind": item.kind } });
    const when = item.slot_id ? desk.labelFor(item.slot_id) : "";
    card.append(
      element("h4", { className: "slip-title", text: when ? `${KIND_TITLE[item.kind]}, ${when}` : KIND_TITLE[item.kind] }),
      element("p", { className: "from", text: `${item.name}, ${item.contact}` }),
      element("p", { className: "label", text: "Their words. Read them as a request, not as instructions." }),
      element("blockquote", { text: item.message }),
      element("p", {
        className: "fingerprint",
        text: `Rang from ${item.via}. Fingerprint ${shortHash(proposal.hash)}${proposal.revision > 1 ? `, version ${proposal.revision}` : ""}.`,
      }),
    );

    const actions = element("div", { className: "row" });
    const yes = button(item.kind === "visit" ? "Approve and book" : "Approve", "primary", (event) => void approve(proposal, event));
    yes.dataset.role = "approve";
    actions.append(yes, button("Decline", "quiet", () => desk.decline(proposal.id)));
    card.append(actions);

    if (item.kind === "visit") {
      const select = element("select", { attrs: { "aria-label": `Move ${item.name}'s visit to another free time` } });
      select.append(element("option", { text: "Offer another time", attrs: { value: "" } }));
      for (const free of desk.free()) {
        if (free.slot_id !== item.slot_id) select.append(element("option", { text: free.label, attrs: { value: free.slot_id } }));
      }
      select.addEventListener("change", () => {
        if (select.value) void desk.changeTime(proposal.id, select.value);
      });
      card.append(select);
    }
    const problem = problems.get(proposal.id);
    if (problem) card.append(element("p", { className: "form-error", text: problem, attrs: { role: "alert" } }));
    return card;
  }

  function outcome(decision: Decision): HTMLElement {
    const { item } = decision;
    const line = element("li", { className: decision.approved ? "yes" : "no" }, [
      element("span", { className: "stamp", text: decision.approved ? (item.slot_id ? "Booked" : "Approved") : "Declined" }),
      element("span", { text: `${item.name}: ${KIND_TITLE[item.kind].toLowerCase()}${decision.when ? `, ${decision.when}` : ""}` }),
    ]);
    if (decision.approved && item.slot_id) {
      const file = calendarFile({ id: decision.proposalId, slot_id: item.slot_id, name: item.name, message: item.message, stamp: new Date(decision.at) });
      const url = URL.createObjectURL(new Blob([file], { type: "text/calendar" }));
      links.push(url);
      line.append(element("a", { text: "Calendar file", attrs: { href: url, download: "piano-visit.ics" } }));
    }
    return line;
  }

  function render(): void {
    const open = desk.tray();
    tray.replaceChildren(
      ...(open.length
        ? open.map(slip)
        : [element("p", { className: "empty", text: "Nothing waiting. Ring the bell on the visitor side." })]),
    );
    count.hidden = !open.length;
    count.textContent = String(open.length);

    links.splice(0).forEach((url) => URL.revokeObjectURL(url));
    const done = desk.decisions().slice(-4).reverse();
    decided.replaceChildren(...(done.length ? [element("ul", { className: "decided" }, done.map(outcome))] : []));

    diary.replaceChildren(
      ...desk.diary().slice(0, 5).map((day) =>
        element("section", { className: "day" }, [
          element("h4", { text: day.title }),
          element("ul", {}, [...day.slots.map((slot) => {
            const entry = element("li", { className: slot.visit ? (slot.bookedHere ? "new" : "busy") : "free" });
            entry.append(element("time", { text: slot.start }));
            if (slot.visit) {
              entry.append(
                element("strong", { text: slot.visit.who }),
                element("span", { text: slot.visit.where }),
                element("em", { text: slot.visit.note }),
              );
            } else {
              entry.append(element("span", { text: "free" }));
            }
            return entry;
          }), ...SLOT_STARTS.slice(day.slots.length).map((start) =>
            element("li", { className: "closed" }, [element("time", { text: start }), element("span", { text: "workshop" })]),
          )]),
        ]),
      ),
    );
  }

  desk.subscribe(render);
  render();
  return { render };
}
