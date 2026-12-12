// Class-days rules, kept apart from index.ts so scripts/class_days_test.ts can run them without a database.
// Mirrors src/lib/classdays.js (slotsFor, slotDays, fitsPlan).
export type Slot = { key: string; days?: string[]; plans?: string[] };
type Plan = { key: string; billing?: string; classes?: number | null } | null;

/** null when the pick is fine, else the reason (shown to the family). */
export function checkPick(sched: { days: string[]; slots: Slot[] }, plan: Plan, rawDays: unknown, slot: string): string | null {
  const want = Array.isArray(rawDays) ? rawDays.map(String) : [];
  if (!want.length) return "pick at least one day";
  const own = plan ? sched.slots.filter((s) => Array.isArray(s.plans) && s.plans.includes(plan.key)) : [];
  const allowed = own.length ? own : sched.slots.filter((s) => !(Array.isArray(s.plans) && s.plans.length));
  const sl = allowed.find((s) => s.key === slot);
  if (!sl) return sched.slots.some((s) => s.key === slot) ? "that class time isn't part of this plan" : "pick a class time";
  const runs = Array.isArray(sl.days) && sl.days.length ? sched.days.filter((d) => sl.days!.includes(d)) : sched.days;
  if (new Set(want).size !== want.length || !want.every((d) => runs.includes(d))) return "pick from the days that class runs";
  const n = plan?.billing === "monthly" && plan.classes ? Math.max(1, Math.round(plan.classes / 4)) : null;
  if (n && want.length !== n) return `this plan is ${n} day${n === 1 ? "" : "s"} a week, pick ${n}`;
  return null;
}
