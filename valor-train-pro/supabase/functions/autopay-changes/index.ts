// ════════════════════════════════════════════════════════════════════════
// Edge Function · autopay-changes  (Valor Train Pro) — coaches change a family's autopay (Omar 11/11/2026)
//   POST {action:"change_plan", subscription_id, plan_key}
//        → the new monthly plan and price start at the NEXT charge. Nothing is charged or refunded today,
//          this month's classes stay as they are, and the commitment count carries over.
//   POST {action:"change_date", subscription_id, date:"YYYY-MM-DD"}
//        → the next charge moves to that date (9am Pacific) and then repeats on that day every month.
//          Nothing is charged today; classes stay usable until the new date.
//   Coaches only, except a parent can move their OWN athlete's plan UP to a bigger monthly plan (Omar 12/2/2026).
//   Smaller plans stay with the coach. The parent gets an email saying what changed (the Live example athlete emails Omar only);
//   when a parent made the change, every coach gets a short email too.
//   Its own function on purpose: `staff` runs Start autopay / Update card / Cancel for every family and
//   is not touched by this.
// Deploy: supabase functions deploy autopay-changes --no-verify-jwt --project-ref gpotwyuttkkygvxzktep --use-api
// ════════════════════════════════════════════════════════════════════════
import { admin, appOrigin, bad, cors, enrollmentConfig, json, userFromRequest } from "../_shared/common.ts";
import { CHARGE_HOUR, coverUntil, fmtDayPT, isMonthly, ptToUtc } from "../_shared/billing.ts";
import { btn, esc, mailConfigured, sendMail, wrapHtml } from "../_shared/mail.ts";
import { staffRecipients } from "../_shared/alerts.ts";

const COACH_PHONE = "509-987-4612";
const TEST_ONLY = "omar@playbookmarketing.studio";
const API = (Deno.env.get("STRIPE_API_BASE") || "https://api.stripe.com").replace(/\/$/, "");
const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;

class StripeError extends Error { constructor(message: string, public status: number) { super(message); } }
/** One Stripe call. `params` is already flat ("items[0][id]": "..."). */
async function stripe(method: "GET" | "POST", path: string, params?: Record<string, string>) {
  const res = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${Deno.env.get("STRIPE_SECRET_KEY")}`, ...(params ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new StripeError(data?.error?.message || `Stripe error ${res.status}`, res.status);
  return data;
}

/** The autopay row, its athlete and its live Stripe subscription, or the reason it can't be changed. */
async function load(subId: string) {
  const { data: sub } = await admin.from("subscriptions").select("*").eq("id", subId).maybeSingle();
  if (!sub) return { error: bad("autopay not found", 404) };
  if (sub.status === "past_due") return { error: bad("The last charge failed. Get the card fixed first, then change it.", 409) };
  if (sub.status !== "active" || !sub.stripe_subscription_id) return { error: bad("This autopay isn't active", 409) };
  if (sub.cancel_at_period_end) return { error: bad("This autopay is set to end. Tap Keep autopay on first.", 409) };
  const { data: a } = await admin.from("athletes").select("id, first_name, last_name, parent_id, parent_email, parent_name, is_example").eq("id", sub.athlete_id).maybeSingle();
  const s = await stripe("GET", `/v1/subscriptions/${sub.stripe_subscription_id}`);
  if (!["active", "trialing"].includes(s.status)) return { error: bad("Stripe shows this autopay as not active", 409) };
  return { sub, a: (a || {}) as Record<string, any>, s };
}

async function tellParent(req: Request, a: Record<string, any>, subject: string, lines: string[]) {
  let to = String(a.parent_email || "").toLowerCase();
  if (a.parent_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", a.parent_id).maybeSingle();
    to = String(p?.email || to).toLowerCase();
  }
  if (a.is_example) to = TEST_ONLY;
  if (!to || to.endsWith(".test") || !mailConfigured()) return false;
  const origin = (Deno.env.get("APP_URL") || appOrigin(req)).replace(/\/$/, "");
  const hi = String(a.parent_name || "").trim().split(/\s+/)[0];
  try {
    await sendMail({
      to, subject,
      text: `${hi ? `Hi ${hi}, ` : ""}${lines.join(" ")} Nothing is charged today. See it in the app: ${origin}/account Questions? Text 509-987-4612.`,
      html: wrapHtml(subject, `<p>${hi ? `Hi ${esc(hi)}, ` : ""}${lines.map(esc).join("<br>")}</p><p>Nothing is charged today.</p>${btn(`${origin}/account`, "See it in the app")}`,
        "Questions? Reply to this email or text 509-987-4612."),
    });
    return true;
  } catch (e) { console.error("autopay change mail failed", (e as Error).message); return false; }
}

/** Every coach hears when a PARENT changes a plan (Omar 12/2/2026). Same coach list as the payment alerts. Never fails the change. */
async function tellCoaches(req: Request, a: Record<string, any>, who: string, athlete: string, from: string, to: string, amount: string, next: string) {
  if (!mailConfigured()) return false;
  try {
    const recipients = await staffRecipients(!!a.is_example);
    if (!recipients.length) return false;
    const origin = (Deno.env.get("APP_URL") || appOrigin(req)).replace(/\/$/, "");
    const page = `${origin}/admin/athletes/${a.id}`;
    const subject = `${who} moved ${athlete} to ${to}`;
    const line = `${who} changed ${athlete}'s plan from ${from} to ${to}. New amount ${amount} a month, starting at the next charge on ${next}. Nothing was charged today.`;
    await sendMail({ to: recipients, subject, text: `${line} Athlete page: ${page}`, html: wrapHtml(subject, `<p>${esc(line)}</p>${btn(page, "Open athlete page")}`) });
    return true;
  } catch (e) { console.error("autopay change coach mail failed", (e as Error).message); return false; }
}

/** The Stripe product a plan's price hangs off: valor_plan_<key>, made the first time that plan is picked and
 *  reused after. Its name is what the receipt says, so it follows the plan's current name. */
async function planProduct(item: { key: string; name: string }): Promise<{ product: string; receipt_name: boolean }> {
  const id = `valor_plan_${String(item.key).toLowerCase().replace(/[^a-z0-9_]+/g, "_")}`.slice(0, 80);
  const name = `Valor Sports Academy: ${item.name}`;
  let found: Record<string, any> | null = null;
  try { found = await stripe("GET", `/v1/products/${id}`); }
  catch (e) { if (!(e instanceof StripeError) || e.status !== 404) throw e; }
  if (found?.deleted) {
    // someone deleted it in Stripe and a deleted id can't be reused: make a fresh one for this change
    const made = await stripe("POST", "/v1/products", { name, "metadata[plan_key]": item.key });
    return { product: made.id, receipt_name: true };
  }
  if (!found) {
    try { await stripe("POST", "/v1/products", { id, name, "metadata[plan_key]": item.key }); }
    catch (e) { if (!(e instanceof StripeError) || !/already exists/i.test(e.message)) throw e; } // two changes at once: the other made it
    return { product: id, receipt_name: true };
  }
  if (found.active === false) await stripe("POST", `/v1/products/${id}`, { active: "true" }); // must be on, or the new price is refused
  let receipt_name = true;
  if (found.name !== name) {
    try { await stripe("POST", `/v1/products/${id}`, { name }); } catch (e) { receipt_name = false; console.error("plan product rename failed", (e as Error).message); }
  }
  return { product: id, receipt_name };
}

async function changePlan(req: Request, userId: string, byParent: boolean, body: Record<string, any>) {
  const cfg = await enrollmentConfig();
  const item = cfg.items.find((x) => x.key === body.plan_key && isMonthly(x as any));
  if (byParent) {
    // a parent may only touch their own athlete's autopay: anything else (or a made-up id) is the same 403, so ids can't be probed
    const { data: own } = await admin.from("subscriptions").select("id, plan_key, amount_cents, athletes(parent_id)").eq("id", String(body.subscription_id || "")).maybeSingle();
    if (!own || (own as any).athletes?.parent_id !== userId) return bad("not your athlete", 403);
    if (!item || !(item.amount_cents >= 50)) return bad("pick a monthly plan");
    // up only, and checked before anything is sent to Stripe so a refusal changes nothing (Omar 12/2/2026)
    if (!(item.amount_cents > own.amount_cents)) return bad(`To move to a smaller plan, text your coach at ${COACH_PHONE}.`, 409);
  }
  const r = await load(String(body.subscription_id || ""));
  if (r.error) return r.error;
  const { sub, a, s } = r;
  if (!item || !(item.amount_cents >= 50)) return bad("pick a monthly plan");
  if (item.key === sub.plan_key && item.amount_cents === sub.amount_cents) return bad("They're already on that plan", 409);
  const line = s.items?.data?.[0];
  if (!line?.id) return bad("Stripe's copy of this autopay looks different than expected. Text Omar.", 409);
  const athlete = [a.first_name, a.last_name].filter(Boolean).join(" ");

  // The new price hangs off a product Valor owns (one per plan), never off the autopay's own product.
  // Checkout builds that one inline, and Stripe locks an inline product: it is inactive, a new price on it is
  // refused ("marked as inactive", Corey 12/1/2026), and it can't be switched on or renamed ("created by Stripe
  // automatically, so you can only update its metadata", Corey 12/2/2026). Nothing is sent to the
  // subscription until the plan's product is ready, so a refusal here changes nothing.
  const { product, receipt_name } = await planProduct(item);
  await stripe("POST", `/v1/subscriptions/${s.id}`, {
    "items[0][id]": line.id,
    "items[0][price_data][currency]": "usd",
    "items[0][price_data][product]": product,
    "items[0][price_data][unit_amount]": String(item.amount_cents),
    "items[0][price_data][recurring][interval]": "month",
    proration_behavior: "none",
    description: `${item.name} · ${athlete}`,
    "metadata[plan_key]": item.key,
  });

  const { error } = await admin.from("subscriptions").update({
    plan_key: item.key, plan_name: item.name, amount_cents: item.amount_cents, classes_per_month: item.classes ?? null, updated_at: new Date().toISOString(),
  }).eq("id", sub.id);
  if (error) return bad("Stripe is changed but the app didn't save it. Text Omar.", 500);
  const next = sub.current_period_end ? fmtDayPT(sub.current_period_end) : "the next charge";
  const parent_emailed = await tellParent(req, a, "Your Valor plan changed", [
    `${byParent ? "You" : "A coach"} changed ${a.first_name || "your athlete"}'s plan to ${item.name}.`,
    `Your next payment is ${money(item.amount_cents)} on ${next}, then ${money(item.amount_cents)} every month.`,
  ]);
  let coaches_emailed = false;
  if (byParent) {
    const { data: me } = await admin.from("profiles").select("full_name").eq("id", userId).maybeSingle();
    const who = String(me?.full_name || a.parent_name || "A parent").trim();
    coaches_emailed = await tellCoaches(req, a, who, athlete, sub.plan_name, item.name, money(item.amount_cents), next);
  }
  console.log("autopay plan changed", sub.id, sub.plan_key, "->", item.key, "by", byParent ? "parent" : "coach", userId);
  return json({ ok: true, plan_name: item.name, amount_cents: item.amount_cents, next_charge_at: sub.current_period_end, parent_emailed, coaches_emailed, receipt_name });
}

async function changeDate(req: Request, staffId: string, body: Record<string, any>) {
  const date = String(body.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad("pick a date");
  const [y, m, d] = date.split("-").map(Number);
  const when = ptToUtc(y, m, d, CHARGE_HOUR);
  if (Number.isNaN(when.getTime())) return bad("that date doesn't look right");
  if (when.getTime() - Date.now() < 48 * 3600000) return bad("pick a date at least 2 days out");
  if (when.getTime() - Date.now() > 62 * 86400000) return bad("pick a date within the next 2 months");
  const r = await load(String(body.subscription_id || ""));
  if (r.error) return r.error;
  const { sub, a, s } = r;
  if (sub.current_period_end && Math.abs(new Date(sub.current_period_end).getTime() - when.getTime()) < 3600000) return bad("That's already the charge date", 409);

  // moving the end of the free stretch moves the next charge, and the monthly day with it. No charge, no credit.
  await stripe("POST", `/v1/subscriptions/${s.id}`, { trial_end: String(Math.floor(when.getTime() / 1000)), proration_behavior: "none" });
  const { error } = await admin.from("subscriptions").update({ current_period_end: when.toISOString(), updated_at: new Date().toISOString() }).eq("id", sub.id);
  if (error) return bad("Stripe is changed but the app didn't save it. Text Omar.", 500);
  // a later date: this month's classes stay usable until then (never shortened)
  const { data: packs } = await admin.from("payments").select("id, covers_until").eq("subscription_id", sub.id).eq("status", "paid").gt("covers_until", new Date().toISOString());
  for (const p of packs || []) {
    if (new Date(p.covers_until) < new Date(coverUntil(when))) await admin.from("payments").update({ covers_until: coverUntil(when) }).eq("id", p.id);
  }
  const parent_emailed = await tellParent(req, a, "Your Valor payment date changed", [
    `A coach moved ${a.first_name || "your athlete"}'s payment date.`,
    `Your next payment is ${money(sub.amount_cents)} on ${fmtDayPT(when)}, then on the ${ordinal(d)} of every month.`,
  ]);
  console.log("autopay date changed", sub.id, sub.current_period_end, "->", when.toISOString(), "by", staffId);
  return json({ ok: true, next_charge_at: when.toISOString(), parent_emailed });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("POST only", 405);
  const user = await userFromRequest(req);
  if (!user) return bad("sign in first", 401);
  const { data: prof } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isCoach = prof?.role === "admin", isParent = prof?.role === "parent";
  if (!isCoach && !isParent) return bad("coaches only", 403);
  if (!Deno.env.get("STRIPE_SECRET_KEY")) return json({ configured: false });
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return bad("invalid json"); }
  try {
    if (body.action === "change_plan") return await changePlan(req, user.id, !isCoach, body);
    if (body.action === "change_date") return isCoach ? await changeDate(req, user.id, body) : bad("coaches only", 403);
    return bad("unknown action", 404);
  } catch (e) {
    if (e instanceof StripeError) { console.error("stripe refused", body.action, e.message); return bad(`Stripe said no: ${e.message}`, 502); }
    console.error("autopay-changes failed", body?.action, e);
    return bad("server error", 500);
  }
});
