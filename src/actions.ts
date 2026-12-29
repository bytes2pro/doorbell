/**
 * The site's own functions, offered to the agents as website_* tools.
 *
 * There is deliberately no action that approves, books or reads the diary. What an agent
 * can do ends at putting a request in Odile's tray, after the visitor confirms it.
 */
import type { Desk } from "./desk.ts";
import { BUSINESS, HOUSE_RULES, KINDS, LIMITS, PRICES, QUOTE_NEEDS } from "./rules.ts";
import type { DeskRequest } from "./rules.ts";

export interface ActionDefinition {
  name: string;
  description: string;
  effect: "read" | "write" | "irreversible";
  inputSchema: Record<string, unknown>;
  availability?: "local-only" | "bridge";
  callerOrigins?: string[];
  confirmsInWindow?: boolean;
  execute: (args: Record<string, unknown>, context?: { callerOrigin?: string }) => unknown;
}

const NOTHING = { type: "object", properties: {}, additionalProperties: false };
export const WEEKDAY_CHOICES = ["any", "monday", "tuesday", "wednesday", "thursday", "friday"];
export const PART_CHOICES = ["any", "morning", "afternoon"];
export const SHOWN_SLOTS = 8;

export function readActions(desk: Desk): ActionDefinition[] {
  return [
    {
      name: "get_house_rules",
      description: "Read the business's name, work and house rules. Changes nothing. Call it before explaining or refusing anything.",
      effect: "read",
      inputSchema: NOTHING,
      execute: () => ({ business: BUSINESS.name, owner: BUSINESS.owner, work: BUSINESS.work, rules: HOUSE_RULES }),
    },
    {
      name: "get_price_list",
      description: "Read the public price list and what a quote needs. Changes nothing.",
      effect: "read",
      inputSchema: NOTHING,
      execute: () => ({ prices: PRICES, for_a_quote: QUOTE_NEEDS }),
    },
    {
      name: "check_availability",
      description: "List free 90 minute visit times, with the slot_id of each. It returns times only: who else is booked, and where, is not available to anyone but the owner.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          day: { type: "string", enum: WEEKDAY_CHOICES, description: "A weekday, or any." },
          part: { type: "string", enum: PART_CHOICES, description: "Morning, afternoon or any." },
        },
      },
      execute: (args) => {
        const free = desk.free({ day: args.day as string, part: args.part as string });
        return { free: free.slice(0, SHOWN_SLOTS), total: free.length, note: "Free times only." };
      },
    },
  ];
}

export const SEND_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "name", "contact", "message"],
  properties: {
    kind: { type: "string", enum: [...KINDS], description: "message, visit or quote." },
    name: { type: "string", minLength: 1, maxLength: LIMITS.name, description: "The visitor's name, as they gave it." },
    contact: { type: "string", format: "email", maxLength: LIMITS.contact, description: "The visitor's email, as they gave it." },
    message: { type: "string", minLength: 1, maxLength: LIMITS.message, description: "What it is about, in the visitor's words." },
    slot_id: { type: "string", maxLength: 40, description: "For a visit only: a slot_id from check_availability." },
  },
};

export const SENT_NOTE = "It is in Odile's tray. Nothing is booked until she approves it.";

export function sendResult(desk: Desk, request: DeskRequest, sent: { proposalId: string; hash: string }) {
  return {
    ok: true,
    reference: sent.proposalId.slice(0, 8),
    status: "waiting for Odile",
    ...(request.slot_id ? { time: desk.labelFor(request.slot_id) } : {}),
    note: SENT_NOTE,
  };
}

export function sendAction(desk: Desk): ActionDefinition {
  return {
    name: "send_request",
    description: "Put one request (a message, a visit or a quote) in the owner's tray. The visitor is shown the exact content and must press Send. It books nothing: the owner decides later. Use only a name and email the visitor gave.",
    effect: "irreversible",
    inputSchema: SEND_SCHEMA,
    execute: async (args) => {
      const request = args as unknown as DeskRequest;
      const sent = await desk.send(request, "this page");
      return sent.ok ? sendResult(desk, request, sent) : sent;
    },
  };
}

export function siteActions(desk: Desk): ActionDefinition[] {
  return [...readActions(desk), sendAction(desk)];
}
