// deno run scripts/clinic_test.ts — the clinic rules in supabase/functions/_shared/clinic.ts
import { clinicsFrom, closesAt, dayLabel, isFull, isOpen, startsAt } from "../supabase/functions/_shared/clinic.ts";

let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};

const settings = { items: [{ key: "oline", title: "O-line clinic", blurb: "x", days: [
  { key: "oline_1229", date: "2026-12-29", start: "11:00", end: "12:00", grades: "K to 6th grade", amount_cents: 3000 },
  { key: "oline_1230", date: "2026-12-30", start: "11:00", end: "12:00", grades: "7th to 12th grade", amount_cents: 3000, cap: 15 },
  { key: "bad_date", date: "12/31", start: "11:00", amount_cents: 3000 },
  { key: "bad_price", date: "2026-12-31", start: "11:00", amount_cents: 0 },
] }, { title: "no key" }] };

const cs = clinicsFrom(settings);
eq("one clinic kept (no key dropped)", cs.length, 1);
eq("bad days dropped", cs[0].days.map((d) => d.key), ["oline_1229", "oline_1230"]);
eq("missing settings is no clinics", clinicsFrom(null), []);
const [tue, wed] = cs[0].days;
eq("starts 11am Pacific (PST, UTC-8)", startsAt(tue).toISOString(), "2026-12-29T19:00:00.000Z");
eq("closes at the start by default", closesAt(tue).toISOString(), "2026-12-29T19:00:00.000Z");
eq("sell_until wins", closesAt({ ...tue, sell_until: "2026-12-28T08:00:00Z" }).toISOString(), "2026-12-28T08:00:00.000Z");
eq("open the week before", isOpen(tue, new Date("2026-12-22T12:00:00Z")), true);
eq("open a minute before", isOpen(tue, new Date("2026-12-29T18:59:00Z")), true);
eq("closed at the start", isOpen(tue, new Date("2026-12-29T19:00:00Z")), false);
eq("Tue closed while Wed still open on 12/29 noon", [isOpen(tue, new Date("2026-12-29T20:00:00Z")), isOpen(wed, new Date("2026-12-29T20:00:00Z"))], [false, true]);
eq("no cap is never full", isFull(tue, 500), false);
eq("cap 15, 14 taken", isFull(wed, 14), false);
eq("cap 15, 15 taken", isFull(wed, 15), true);
eq("label", dayLabel(tue), "Tue, Dec 29, 11 AM to noon · K to 6th grade");
eq("label wed", dayLabel(wed), "Wed, Dec 30, 11 AM to noon · 7th to 12th grade");
eq("summer time start (PDT, UTC-7)", startsAt({ ...tue, date: "2027-07-13", start: "9:30" }).toISOString(), "2027-07-13T16:30:00.000Z");

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
if (fails) Deno.exit(1);
