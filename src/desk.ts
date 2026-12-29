/**
 * The desk: two gates and the diary.
 *
 * The visitor's gate holds what is about to be sent, until the visitor presses Send.
 * The owner's gate holds what has arrived, until Odile presses Approve. Agents can draft
 * into the first one only, and nothing in either gate is released without a person.
 */
import { canonicalJson, createGate, GateError } from "../packages/gate/src/index.ts";
import type { Gate, GateSnapshot, Proposal, VerifyHuman } from "../packages/gate/src/index.ts";
import { freeTimes, privateDays } from "./diary.ts";
import type { Booking, DiaryDay, FreeQuery, Slot } from "./diary.ts";
import { checkRequest } from "./rules.ts";
import type { CheckResult, DeskRequest, Waiting } from "./rules.ts";

export interface TrayItem extends DeskRequest {
  /** Where it came from: this page, or the site whose agent rang. */
  via: string;
}

export interface Refusal {
  at: number;
  reason: string;
}

export interface Decision {
  at: number;
  proposalId: string;
  approved: boolean;
  item: TrayItem;
  when: string;
}

export interface DeskStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DeskOptions {
  storage?: DeskStorage | null;
  now?: () => Date;
  verifyHuman?: VerifyHuman;
}

interface Saved {
  version: 1;
  tray: GateSnapshot;
  bookings: Booking[];
  decisions: Decision[];
}

export const STORAGE_KEY = "doorbell.desk.v1";

export function createDesk(options: DeskOptions = {}) {
  const storage = options.storage ?? null;
  const now = options.now ?? (() => new Date());
  const gateOptions = {
    now: () => now().getTime(),
    ...(options.verifyHuman ? { verifyHuman: options.verifyHuman } : {}),
  };
  const visitor: Gate = createGate(gateOptions);
  const owner: Gate = createGate(gateOptions);
  let bookings: Booking[] = [];
  let decisions: Decision[] = [];
  const refusals: Refusal[] = [];
  const listeners = new Set<() => void>();

  const changed = (): void => listeners.forEach((listener) => listener());

  function save(): void {
    const saved: Saved = { version: 1, tray: owner.snapshot(), bookings, decisions };
    storage?.setItem(STORAGE_KEY, JSON.stringify(saved));
    changed();
  }

  function load(): void {
    const text = storage?.getItem(STORAGE_KEY);
    if (!text) return;
    try {
      const saved = JSON.parse(text) as Saved;
      if (saved.version !== 1) return;
      owner.restore(saved.tray);
      bookings = saved.bookings;
      decisions = saved.decisions;
    } catch {
      storage?.removeItem(STORAGE_KEY);
    }
  }

  const tray = (): Proposal[] => owner.list().filter((p) => p.status === "pending" || p.status === "approved");
  const itemOf = (proposal: Proposal): TrayItem => proposal.content as unknown as TrayItem;
  const waiting = (): Waiting[] => tray().map((p) => ({ contact: itemOf(p).contact, kind: itemOf(p).kind }));

  function free(query?: FreeQuery): Slot[] {
    return freeTimes(now(), bookings, query);
  }

  function refuse(reason: string): { ok: false; reason: string } {
    refusals.push({ at: now().getTime(), reason });
    changed();
    return { ok: false, reason };
  }

  function check(input: unknown): CheckResult {
    const result = checkRequest(input, { freeSlotIds: new Set(free().map((s) => s.slot_id)), waiting: waiting() });
    if (!result.ok) refuse(result.reason);
    return result;
  }

  const labelFor = (slot_id: string): string =>
    privateDays(now()).flatMap((d) => d.slots).find((s) => s.slot_id === slot_id)?.label ?? slot_id;

  load();

  return {
    free,
    check,
    refuse,
    labelFor,
    itemOf,
    tray,
    reload(): void {
      load();
      changed();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    diary: (): DiaryDay[] => privateDays(now(), bookings),
    decisions: (): Decision[] => decisions.slice(),
    refusals: (): Refusal[] => refusals.slice(),
    events: () => owner.events(),

    /** Put a checked request in front of the visitor, ready for them to send. */
    draft(request: DeskRequest): Promise<Proposal> {
      return visitor.propose("send", request);
    },
    /** The visitor pressed Send on exactly this draft. */
    confirmSend(id: string, hash: string, evidence: unknown): Promise<Proposal> {
      return visitor.approve(id, hash, evidence);
    },
    dropDraft(id: string): void {
      visitor.decline(id, "The visitor chose not to send it.");
    },

    /**
     * Deliver to the tray, only if the visitor approved this exact content. The agent's
     * send_request action ends here, so it cannot deliver anything unconfirmed.
     */
    async send(request: DeskRequest, via: string) {
      load();
      const wanted = canonicalJson(request);
      const draft = visitor.list().find((p) => p.status === "approved" && canonicalJson(p.content) === wanted);
      if (!draft) return refuse("The visitor has not confirmed this, so nothing was sent.");
      const receipt = await visitor.release(draft.id, request);
      const checked = check(receipt.content);
      if (!checked.ok) return checked;
      const item: TrayItem = { ...checked.request, via };
      const proposal = await owner.propose("request", item);
      save();
      return { ok: true as const, proposalId: proposal.id, hash: proposal.hash };
    },

    /** Odile changes the time. Any earlier approval is void, and she approves again. */
    async changeTime(id: string, slot_id: string): Promise<Proposal> {
      load();
      const current = owner.get(id);
      if (!current) throw new GateError("not_found", "There is no such request.");
      if (!free().some((s) => s.slot_id === slot_id)) throw new GateError("invalid", "That time is not free.");
      const proposal = await owner.revise(id, { ...itemOf(current), slot_id });
      save();
      return proposal;
    },

    /** Odile pressed Approve. `seenHash` is the fingerprint on the slip she read. */
    async approve(id: string, seenHash: string, evidence: unknown): Promise<Decision> {
      load();
      const current = owner.get(id);
      const open = current?.status === "pending" || current?.status === "approved";
      const wanted = current && open ? itemOf(current).slot_id : undefined;
      if (wanted && !free().some((s) => s.slot_id === wanted)) {
        throw new GateError("invalid", "That time is taken now. Choose another time first.");
      }
      // No await before this call: the click is only live while its handler runs.
      const proposal = await owner.approve(id, seenHash, evidence);
      const receipt = await owner.release(id, proposal.content);
      const approved = receipt.content as unknown as TrayItem;
      if (approved.slot_id) {
        bookings = [...bookings, {
          slot_id: approved.slot_id,
          visit: { who: approved.name, what: "Visit requested at the desk", where: "Address to follow", note: approved.message },
        }];
      }
      const decision: Decision = {
        at: now().getTime(),
        proposalId: id,
        approved: true,
        item: approved,
        when: approved.slot_id ? labelFor(approved.slot_id) : "",
      };
      decisions = [...decisions, decision];
      save();
      return decision;
    },

    decline(id: string): void {
      load();
      const proposal = owner.decline(id, "Odile declined.");
      const item = itemOf(proposal);
      decisions = [...decisions, {
        at: now().getTime(),
        proposalId: id,
        approved: false,
        item,
        when: item.slot_id ? labelFor(item.slot_id) : "",
      }];
      save();
    },

    reset(): void {
      storage?.removeItem(STORAGE_KEY);
      owner.restore({ version: 1, proposals: [], events: [] });
      visitor.restore({ version: 1, proposals: [], events: [] });
      bookings = [];
      decisions = [];
      refusals.length = 0;
      changed();
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;

function browserStorage(): DeskStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The page, the site actions and the bridge window share this one desk. */
export const desk: Desk = createDesk({ storage: browserStorage() });
