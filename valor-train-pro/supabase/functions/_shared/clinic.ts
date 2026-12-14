// Clinic sign-ups (O-line clinic, winter break 2026): the pure rules, shared by fn clinic and scripts/clinic_test.ts.
// The clinic list lives in settings.clinics = { items: [ { key, title, blurb?, days: [ Day ] } ] }.
// Not in settings.enrollment.items on purpose: a clinic is not a class pack, never shows in the plan list, never
// becomes class credit and never unlocks workouts (Omar 12/14). Its money lives in clinic_signups, not payments.
import { ptToUtc } from "./billing.ts";

export type ClinicDay = {
  key: string;            // e.g. "oline_1229", what a sign-up row stores
  date: string;           // "2026-12-29" (Pacific)
  start: string;          // "11:00" (24h, Pacific)
  end?: string;           // "12:00"
  grades?: string;        // "K to 6th grade"
  amount_cents: number;   // 3000
  cap?: number | null;    // spots; null/absent = no limit enforced
  sell_until?: string;    // ISO time sign-ups close; default: the clinic's start time
};
export type Clinic = { key: string; title: string; blurb?: string; days: ClinicDay[] };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}$/;

/** Only well-formed clinics and days (a typo in settings hides that day instead of breaking checkout). */
export function clinicsFrom(value: unknown): Clinic[] {
  const items = Array.isArray((value as any)?.items) ? (value as any).items : [];
  return items
    .filter((c: any) => c && typeof c.key === "string" && c.key && typeof c.title === "string")
    .map((c: any) => ({
      key: c.key, title: c.title, blurb: typeof c.blurb === "string" ? c.blurb : "",
      days: (Array.isArray(c.days) ? c.days : []).filter((d: any) => d && typeof d.key === "string" && d.key
        && DAY_RE.test(d.date || "") && TIME_RE.test(d.start || "") && Number.isInteger(d.amount_cents) && d.amount_cents >= 50),
    }));
}

/** When the clinic starts, as a real instant (Pacific wall clock). */
export function startsAt(day: ClinicDay): Date {
  const [y, m, d] = day.date.split("-").map(Number);
  const [h, min] = day.start.split(":").map(Number);
  return new Date(ptToUtc(y, m, d, h).getTime() + min * 60000);
}

/** Sign-ups close at sell_until if set, else when the clinic starts. */
export function closesAt(day: ClinicDay): Date {
  const t = day.sell_until ? new Date(day.sell_until) : null;
  return t && !Number.isNaN(t.getTime()) ? t : startsAt(day);
}

export const isOpen = (day: ClinicDay, now = new Date()) => now.getTime() < closesAt(day).getTime();

/** Full only when a cap is set. `taken` = paid sign-ups plus checkouts still in progress. */
export const isFull = (day: ClinicDay, taken: number) => typeof day.cap === "number" && day.cap > 0 && taken >= day.cap;

const fmtTime = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 12 && m === 0) return "noon";
  const ap = h < 12 ? "AM" : "PM";
  const h12 = h % 12 || 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${ap}`;
};
/** "Tue, Dec 29" */
export function dayName(day: ClinicDay) {
  const [y, m, d] = day.date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
/** "11 AM to noon" */
export const timeRange = (day: ClinicDay) => (day.end ? `${fmtTime(day.start)} to ${fmtTime(day.end)}` : fmtTime(day.start));
/** "Tue, Dec 29, 11 AM to noon · K to 6th grade": stored on the sign-up so staff lists read the same after settings change. */
export const dayLabel = (day: ClinicDay) => `${dayName(day)}, ${timeRange(day)}${day.grades ? ` · ${day.grades}` : ""}`;
