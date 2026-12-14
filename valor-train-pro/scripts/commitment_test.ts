// Per-plan commitment (QB school: none). Server commitmentFor and app commitmentFor must agree.
// Run: DENO_NO_PACKAGE_JSON=1 deno run --allow-read --import-map=<map stubbing @/api/supabaseClient, @/components/ui/use-toast, @/lib/valor> scripts/commitment_test.ts
import { commitmentFor as server } from "../supabase/functions/_shared/billing.ts";
import { commitmentFor as app } from "../src/lib/autopay.js";

const cfg = { items: [
  { key: "inseason_2x", name: "In-season 2x", amount_cents: 19900, classes: 8, expires_days: null, billing: "monthly" },
  { key: "qb_1x", name: "QB 1x", amount_cents: 9900, classes: 4, expires_days: null, billing: "monthly", commitment_months: 0 },
  { key: "odd", name: "Odd", amount_cents: 9900, classes: 4, expires_days: null, billing: "monthly", commitment_months: 2 },
], monthly: { first_month: "none", commitment_months: 3 } } as any;
const cases: [string | null, number][] = [["inseason_2x", 3], ["qb_1x", 0], ["odd", 2], ["gone_plan", 3], [null, 3]];
let fail = 0;
for (const [k, want] of cases) {
  const s = server(cfg, k), a = app(cfg.items.find((i: any) => i.key === k), cfg.monthly);
  const ok = s === want && a === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${k}: server ${s}, app ${a}, want ${want}`);
}
const noShared = { ...cfg, monthly: {} };
if (server(noShared, "inseason_2x") !== 3 || app(undefined, {}) !== 3) { fail++; console.log("FAIL default 3"); } else console.log("ok   default is 3");
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
if (fail) Deno.exit(1);
