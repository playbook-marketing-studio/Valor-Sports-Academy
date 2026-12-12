// ════════════════════════════════════════════════════════════════════════
// Edge Function · class-days  (Valor Train Pro) — a family picks which days (and time) their athlete comes
// (Corey 11/24/2026, Omar 11/27). Writes athletes.class_days in the format staff already use, "Mon / Wed (PM1)",
// so the athlete page, the roster and the coaches' "Coming today" list all read the same field.
// Service role on purpose: athletes_parent_guard only lets a family change the basics, and this is the one
// other field a family may set, validated here against settings.class_schedule.
//   POST {athlete_id, days:["Mon","Wed"], slot:"PM1", plan_key?}
// 12/12/2026 (QB school, Tue/Thu 4-5 PM): a slot may carry `days` (the days it runs) and `plans` (plan keys that
// use it; a plan-only slot). The plan is plan_key (picked right before checkout) or the athlete's current autopay.
// A plan with a weekly count (classes / 4) needs exactly that many days. Mirrors src/lib/classdays.js fitsPlan.
// Deploy: supabase functions deploy class-days --no-verify-jwt --project-ref gpotwyuttkkygvxzktep --use-api
// ════════════════════════════════════════════════════════════════════════
import { admin, bad, cors, json, userFromRequest } from "../_shared/common.ts";
import { checkPick, type Slot } from "./pick.ts";

const DEFAULT: { days: string[]; slots: Slot[] } = { days: ["Mon", "Tues", "Wed", "Thurs", "Fri"], slots: [{ key: "AM" }, { key: "PM1" }, { key: "PM2" }, { key: "PM3" }] };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("POST only", 405);
  const user = await userFromRequest(req);
  if (!user) return bad("sign in first", 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return bad("invalid json"); }
  try {
    const { data: a } = await admin.from("athletes").select("id, parent_id, user_id, archived_at").eq("id", String(body.athlete_id || "")).maybeSingle();
    if (!a || a.archived_at || (a.parent_id !== user.id && a.user_id !== user.id)) return bad("not your athlete", 403);
    const { data: st } = await admin.from("settings").select("value").eq("key", "class_schedule").maybeSingle();
    const sched = st?.value && Array.isArray(st.value.days) && Array.isArray(st.value.slots) && st.value.slots.length ? st.value : DEFAULT;
    // the plan these days are for: the one being bought, else the current autopay
    let planKey = String(body.plan_key || "");
    if (!planKey) {
      const { data: sub } = await admin.from("subscriptions").select("plan_key").eq("athlete_id", a.id).in("status", ["active", "past_due"]).limit(1).maybeSingle();
      planKey = sub?.plan_key || "";
    }
    const { data: en } = await admin.from("settings").select("value").eq("key", "enrollment").maybeSingle();
    const plan = planKey ? (en?.value?.items || []).find((i: { key: string }) => i.key === planKey) : null;
    if (body.plan_key && !plan) return bad("that plan isn't on the list");
    const err = checkPick(sched, plan, body.days, String(body.slot || ""));
    if (err) return bad(err);
    const days = sched.days.filter((d: string) => (body.days as string[]).includes(d)); // the week's order
    const slot = String(body.slot);
    const class_days = `${days.join(" / ")} (${slot})`;
    const { error } = await admin.from("athletes").update({ class_days }).eq("id", a.id);
    if (error) return bad(error.message, 500);
    return json({ class_days });
  } catch (e) {
    console.error(e);
    return bad("server error", 500);
  }
});
