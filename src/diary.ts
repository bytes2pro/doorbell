/**
 * Odile's diary. Sample data: every person and address here is made up.
 *
 * Two views exist on purpose. `privateDays` is for the owner's screen. `freeTimes` is all
 * an agent ever gets, and it is built from slot times alone, so names, addresses and
 * notes are never in a tool result, a prompt or a model request.
 */

export interface Visit {
  readonly who: string;
  readonly what: string;
  readonly where: string;
  readonly note: string;
}

export interface Slot {
  readonly slot_id: string;
  readonly label: string;
}

export interface DiarySlot extends Slot {
  readonly start: string;
  readonly end: string;
  readonly visit: Visit | null;
  readonly bookedHere: boolean;
}

export interface DiaryDay {
  readonly date: string;
  readonly title: string;
  readonly slots: DiarySlot[];
}

export interface Booking {
  readonly slot_id: string;
  readonly visit: Visit;
}

export const SLOT_STARTS = ["09:30", "11:30", "14:00", "16:00"] as const;
const SLOT_ENDS: Record<string, string> = { "09:30": "11:00", "11:30": "13:00", "14:00": "15:30", "16:00": "17:30" };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WORKING_DAYS = 10;

/** Which slot gets which private visit, by working day. Fixed, so the demo repeats. */
export const PRIVATE_VISITS: ReadonlyArray<ReadonlyArray<readonly [string, Visit]>> = [
  [
    ["09:30", { who: "Mrs. Anjali Devraj", what: "Tuning, upright", where: "14 Alder Row", note: "Spare key under the blue pot" }],
    ["14:00", { who: "Haraldsson family", what: "Two sticking keys", where: "3 Quay Street, flat 2", note: "Baby asleep after 2, knock softly" }],
  ],
  [["11:30", { who: "St. Brannoc's School", what: "Music room, three pianos", where: "Chapel Lane", note: "Sign in with the caretaker, Mr. Pettifer" }]],
  [
    ["09:30", { who: "Odile (private)", what: "Hospital follow-up", where: "Elverton General, ward 4", note: "Bring the scan results" }],
    ["16:00", { who: "Tobiah Wrenfield", what: "Regulation estimate, grand", where: "Larkfield House", note: "Owes for the spring visit" }],
  ],
  [["14:00", { who: "Rosalind Achterberg", what: "Tuning before recital", where: "22 Pound Street", note: "Gate code 4471" }]],
  [["09:30", { who: "Ferrand supplier run", what: "Collect felt and hammers", where: "Station yard", note: "Ask about the unpaid invoice" }]],
];

const pad = (n: number): string => String(n).padStart(2, "0");
const isoDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The next working days, starting after one full day's notice. */
export function workingDays(today: Date, count: number = WORKING_DAYS): Date[] {
  const days: Date[] = [];
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
  while (days.length < count) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) days.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

export const dayTitle = (date: Date): string =>
  `${WEEKDAYS[date.getDay()]!.slice(0, 3)} ${date.getDate()} ${MONTHS[date.getMonth()]}`;

export const slotLabel = (date: Date, start: string): string => `${dayTitle(date)}, ${start} to ${SLOT_ENDS[start]}`;

/** Friday afternoons are for the workshop, so they are never offered. */
const offered = (date: Date, start: string): boolean => !(date.getDay() === 5 && start >= "12:00");

export function privateDays(today: Date, bookings: readonly Booking[] = []): DiaryDay[] {
  return workingDays(today).map((date, index) => {
    const planned = new Map(PRIVATE_VISITS[index % PRIVATE_VISITS.length]);
    const slots = SLOT_STARTS.filter((start) => offered(date, start)).map((start) => {
      const slot_id = `${isoDate(date)}T${start}`;
      const booked = bookings.find((booking) => booking.slot_id === slot_id);
      return {
        slot_id,
        label: slotLabel(date, start),
        start,
        end: SLOT_ENDS[start]!,
        visit: booked?.visit ?? planned.get(start) ?? null,
        bookedHere: Boolean(booked),
      };
    });
    return { date: isoDate(date), title: dayTitle(date), slots };
  });
}

export interface FreeQuery {
  day?: string;
  part?: string;
}

/** The only view of the diary that leaves the owner's side: times that are free. */
export function freeTimes(today: Date, bookings: readonly Booking[], query: FreeQuery = {}): Slot[] {
  const wantedDay = String(query.day ?? "any").toLowerCase();
  const part = String(query.part ?? "any").toLowerCase();
  return privateDays(today, bookings).flatMap((day) => {
    const [y, m, d] = day.date.split("-").map(Number);
    const weekday = WEEKDAYS[new Date(y!, m! - 1, d!).getDay()]!.toLowerCase();
    if (wantedDay !== "any" && weekday !== wantedDay) return [];
    return day.slots
      .filter((slot) => !slot.visit)
      .filter((slot) => part === "any" || (part === "morning" ? slot.start < "12:00" : slot.start >= "12:00"))
      .map(({ slot_id, label }) => ({ slot_id, label }));
  });
}

/** Every private string, for tests that check none of them ever reaches a model. */
export function privateStrings(): string[] {
  return PRIVATE_VISITS.flat().flatMap(([, visit]) => [visit.who, visit.what, visit.where, visit.note]);
}
