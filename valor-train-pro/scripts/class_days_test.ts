// Class days rules (12/12/2026, QB school Tue/Thu only): the server's checkPick and the app's fitsPlan must agree.
// Run: deno run --allow-read scripts/class_days_test.ts
import { checkPick } from "../supabase/functions/class-days/pick.ts";
import { fitsPlan, slotsFor, slotDays } from "../src/lib/classdays.js";

const sched = {
  days: ["Mon", "Tues", "Wed", "Thurs", "Fri"],
  slots: [
    { key: "AM", time: "5:30 to 6:45 AM" }, { key: "PM1", time: "3:30 to 4:45 PM" },
    { key: "PM2", time: "4:45 to 6:00 PM" }, { key: "PM3", time: "6:00 to 7:00 PM" },
    { key: "QB", time: "4:00 to 5:00 PM", who: "QB school", days: ["Tues", "Thurs"], plans: ["qb_1x", "qb_2x"] },
  ],
};
const P = (key: string, classes: number | null, billing = "monthly") => ({ key, classes, billing });
const qb1 = P("qb_1x", 4), qb2 = P("qb_2x", 8), in1 = P("inseason_1x", 4), in2 = P("inseason_2x", 8), off3 = P("offseason_3x", 12), pack = P("drop_in", 1, "");

let fail = 0;
const cases: [string, any, string[], string, boolean][] = [
  ["QB 1x Tue", qb1, ["Tues"], "QB", true],
  ["QB 1x Thu", qb1, ["Thurs"], "QB", true],
  ["QB 1x Wed refused", qb1, ["Wed"], "QB", false],
  ["QB 1x both refused (1 a week)", qb1, ["Tues", "Thurs"], "QB", false],
  ["QB 2x Tue+Thu", qb2, ["Tues", "Thurs"], "QB", true],
  ["QB 2x one day refused", qb2, ["Tues"], "QB", false],
  ["QB plan in a regular time refused", qb1, ["Tues"], "PM1", false],
  ["in-season 2x Mon/Wed PM1", in2, ["Mon", "Wed"], "PM1", true],
  ["in-season plan in QB refused", in2, ["Tues", "Thurs"], "QB", false],
  ["in-season 2x three days refused", in2, ["Mon", "Wed", "Fri"], "PM1", false],
  ["in-season 1x one day", in1, ["Fri"], "AM", true],
  ["off-season 3x", off3, ["Mon", "Wed", "Fri"], "PM3", true],
  ["pack, any number of days", pack, ["Mon", "Tues", "Wed"], "PM2", true],
  ["no plan in QB refused", null, ["Tues"], "QB", false],
  ["unknown time refused", in1, ["Mon"], "PM9", false],
  ["no days refused", in1, [], "AM", false],
  ["weekend refused", in1, ["Sat"], "AM", false],
];
for (const [name, plan, days, slot, ok] of cases) {
  const server = checkPick(sched, plan, days, slot) === null;
  const app = fitsPlan(days.length ? `${days.join(" / ")} (${slot})` : "", sched, plan);
  const pass = server === ok && app === ok;
  if (!pass) fail++;
  console.log(`${pass ? "ok  " : "FAIL"} ${name}  server=${server} app=${app} want=${ok}`);
}
const s1 = JSON.stringify(slotsFor(sched, "qb_2x").map((s: any) => s.key)) === '["QB"]';
const s2 = JSON.stringify(slotsFor(sched, "inseason_1x").map((s: any) => s.key)) === '["AM","PM1","PM2","PM3"]';
const s3 = JSON.stringify(slotDays(sched.slots[4], sched)) === '["Tues","Thurs"]';
for (const [n, v] of [["QB plans see only QB", s1], ["regular plans never see QB", s2], ["QB runs Tue/Thu", s3]] as const) { if (!v) fail++; console.log(`${v ? "ok  " : "FAIL"} ${n}`); }
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
if (fail) Deno.exit(1);
