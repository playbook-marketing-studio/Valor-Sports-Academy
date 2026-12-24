// ════════════════════════════════════════════════════════════════════════
// Edge Function · clinic  (Valor Train Pro) — one link for a clinic (O-line clinic, winter break 2026, Omar 12/14):
// the Instagram DM sends parents to /clinic/<key>, they pick a day, sign up or log in, add their athlete, pay $30.
// Separate from fn family / staff / stripe-webhook on purpose, like fn gift: nothing that already takes money changes.
// The money lives in clinic_signups, never in payments, so a clinic is never class credit and never unlocks
// workouts (a payments row with no class count would count as unlimited classes). The webhook ignores these
// sessions (no payment_id, no client_reference_id); this function confirms with Stripe itself.
//   POST {action:"info", clinic}                (no login) → title, blurb, days with open/full
//   POST {action:"mine", clinic}                → this login's athletes + their sign-ups for this clinic
//   POST {action:"checkout", clinic, day, athlete_id} → Stripe Checkout (one-time) for that day, that athlete
//   POST {action:"checkout", clinic, day, athlete_ids:[..]} → the same for siblings on the same day: one Checkout, one card
//        entry, one line and one clinic_signups row per athlete (12/23/2026, Omar: "make sure they have the ability to add multiple kids")
//   POST {action:"confirm", id}                 (the parent) → pending → paid once Stripe says so (the success page); every
//        athlete paid in that same Checkout comes back in `names`
//   POST {action:"list", clinic?}               (staff) → every sign-up, pending ones checked with Stripe first
//   POST {action:"mark", id, status}            (staff) → refunded | canceled (refund in Stripe, then mark it here)
// Deploy: supabase functions deploy clinic --no-verify-jwt --project-ref gpotwyuttkkygvxzktep --use-api
// ════════════════════════════════════════════════════════════════════════
import { admin, appOrigin, bad, cors, json, requireAdmin, userFromRequest } from "../_shared/common.ts";
import { stripeClient } from "../_shared/checkout.ts";
import { type Clinic, type ClinicDay, clinicsFrom, closesAt, dayLabel, dayName, isFull, isOpen, timeRange } from "../_shared/clinic.ts";
import { esc, mailConfigured, sendMail, wrapHtml } from "../_shared/mail.ts";

const TEST_ONLY = "omar@playbookmarketing.studio";
const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const appUrl = () => (Deno.env.get("APP_URL") || "https://app.valorsportsacademywa.com").replace(/\/$/, "");
const fullName = (a: any) => [a?.first_name, a?.last_name].filter(Boolean).join(" ");
const MAX_AT_ONCE = 4; // a login holds at most 4 athletes (fn family MAX_KIDS)
const listNames = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const IN_PROGRESS_MS = 35 * 60000; // a Stripe Checkout page holds a spot this long (sessions expire at 31 min here)

async function clinicByKey(key: unknown): Promise<Clinic | null> {
  const { data } = await admin.from("settings").select("value").eq("key", "clinics").maybeSingle();
  return clinicsFrom(data?.value).find((c) => c.key === String(key || "")) || null;
}

/** Spots taken per day: paid, plus checkouts started in the last 35 minutes. Only counted when a day has a cap. */
async function takenByDay(c: Clinic) {
  const out: Record<string, number> = {};
  if (!c.days.some((d) => typeof d.cap === "number" && d.cap > 0)) return out;
  const since = new Date(Date.now() - IN_PROGRESS_MS).toISOString();
  const { data } = await admin.from("clinic_signups").select("day_key, status, created_at").eq("clinic_key", c.key)
    .or(`status.eq.paid,and(status.eq.pending,created_at.gte."${since}")`);
  for (const r of data || []) out[r.day_key] = (out[r.day_key] || 0) + 1;
  return out;
}

const publicDay = (d: ClinicDay, taken: number) => ({
  key: d.key, date: d.date, start: d.start, end: d.end || null, grades: d.grades || "", amount_cents: d.amount_cents,
  name: dayName(d), time: timeRange(d), label: dayLabel(d), closes_at: closesAt(d).toISOString(),
  open: isOpen(d), full: isFull(d, taken), cap: typeof d.cap === "number" && d.cap > 0 ? d.cap : null,
});

async function staffTo(testOnly: boolean) {
  if (testOnly) return [TEST_ONLY];
  const { data } = await admin.from("staff_allowlist").select("email");
  return [...new Set((data || []).map((r) => String(r.email).toLowerCase()).filter((e) => e && !e.endsWith(".test")))];
}
/** Send once per key (message_alerts), like the other app alerts. */
async function once(key: string, mail: Parameters<typeof sendMail>[0]) {
  if (!mailConfigured()) return false;
  const { error } = await admin.from("message_alerts").insert({ key });
  if (error) return false; // duplicate = already sent
  try { await sendMail(mail); return true; } catch (e) { await admin.from("message_alerts").delete().eq("key", key); console.error("clinic mail", e); return false; }
}

async function alertStaff(s: any) {
  const { data: a } = await admin.from("athletes").select("first_name, last_name, age, parent_name, parent_phone, is_example").eq("id", s.athlete_id).maybeSingle();
  const parentEmail = s.parent_id ? ((await admin.auth.admin.getUserById(s.parent_id)).data?.user?.email || "").toLowerCase() : "";
  const test = !!a?.is_example || parentEmail.endsWith(".test");
  const subject = `Clinic sign-up: ${fullName(a)}, ${s.day_label.split(",").slice(0, 2).join(",")}`;
  const facts = [a?.age && `Age ${a.age}`, a?.parent_name && `Parent ${a.parent_name}`, a?.parent_phone, parentEmail].filter(Boolean).join(" · ");
  const text = `${fullName(a)} is signed up for the ${s.clinic_title}: ${s.day_label}. Paid ${money(s.amount_cents)} by card. ${facts}. Everyone signed up: ${appUrl()}/admin/clinic`;
  await once(`clinic:${s.id}:paid`, {
    to: await staffTo(test), subject, text,
    html: wrapHtml(subject, `<p><strong>${esc(fullName(a))}</strong> is signed up for the ${esc(s.clinic_title)}: <strong>${esc(s.day_label)}</strong>.</p><p>Paid ${esc(money(s.amount_cents))} by card.${facts ? ` ${esc(facts)}.` : ""}</p><p><a href="${appUrl()}/admin/clinic">See everyone signed up</a></p>`),
  });
}

/** pending → paid (or canceled when the Checkout page expired), asking Stripe. Never touches paid/refunded rows. */
async function refresh(s: any) {
  if (s.status !== "pending" || !s.stripe_checkout_session_id) return s;
  let cs: any;
  try { cs = await stripeClient().checkout.sessions.retrieve(s.stripe_checkout_session_id); } catch (e) { console.error("clinic refresh", e); return s; }
  const now = new Date().toISOString();
  if (cs.status === "expired") {
    const { data } = await admin.from("clinic_signups").update({ status: "canceled", updated_at: now }).eq("id", s.id).eq("status", "pending").select("*").maybeSingle();
    return data || s;
  }
  if (cs.payment_status !== "paid") return s;
  const { data: moved } = await admin.from("clinic_signups").update({
    status: "paid", paid_at: now, updated_at: now,
    stripe_payment_intent_id: typeof cs.payment_intent === "string" ? cs.payment_intent : null,
  }).eq("id", s.id).eq("status", "pending").select("*").maybeSingle();
  if (!moved) return (await admin.from("clinic_signups").select("*").eq("id", s.id).maybeSingle()).data || s;
  try { await alertStaff(moved); } catch (e) { console.error("clinic alert", e); }
  return moved;
}

/** Athletes on this login: the parent's kids, or the athlete's own record. */
async function myAthletes(uid: string) {
  const { data } = await admin.from("athletes").select("id, first_name, last_name, age, parent_id, user_id")
    .or(`parent_id.eq.${uid},user_id.eq.${uid}`).is("archived_at", null).order("first_name");
  return data || [];
}

const forFamily = (s: any) => ({ id: s.id, athlete_id: s.athlete_id, day_key: s.day_key, day_label: s.day_label, status: s.status, amount_cents: s.amount_cents, paid_at: s.paid_at });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("POST only", 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return bad("invalid json"); }
  try {
    if (body.action === "info") {
      const c = await clinicByKey(body.clinic);
      if (!c) return bad("That clinic isn't open for sign-ups.", 404);
      const taken = await takenByDay(c);
      // multi: this build takes several athletes in one checkout, so the page may offer it
      return json({ key: c.key, title: c.title, blurb: c.blurb, multi: true, days: c.days.map((d) => publicDay(d, taken[d.key] || 0)) });
    }

    if (body.action === "list" || body.action === "mark") {
      const staff = await requireAdmin(req);
      if (!staff) return bad("staff only", 403);
      if (body.action === "mark") {
        const status = String(body.status || "");
        if (!["refunded", "canceled"].includes(status)) return bad("status must be refunded or canceled");
        const { data, error } = await admin.from("clinic_signups").update({ status, updated_at: new Date().toISOString() })
          .eq("id", String(body.id || "")).in("status", status === "refunded" ? ["paid"] : ["pending", "paid"]).select("*").maybeSingle();
        if (error) return bad(error.message, 500);
        if (!data) return bad("that sign-up can't be changed", 409);
        return json({ ok: true, status: data.status });
      }
      let q = admin.from("clinic_signups").select("*").order("created_at", { ascending: true });
      if (body.clinic) q = q.eq("clinic_key", String(body.clinic));
      const { data: rows0 } = await q;
      const rows = await Promise.all((rows0 || []).map(refresh));
      const ids = [...new Set(rows.map((r) => r.athlete_id))];
      const { data: kids } = ids.length ? await admin.from("athletes").select("id, first_name, last_name, age, parent_name, parent_phone, parent_email, is_example").in("id", ids) : { data: [] };
      const byId = new Map((kids || []).map((k) => [k.id, k]));
      const { data: sv } = await admin.from("settings").select("value").eq("key", "clinics").maybeSingle();
      return json({
        clinics: clinicsFrom(sv?.value).map((c) => ({ key: c.key, title: c.title, days: c.days.map((d) => ({ key: d.key, label: dayLabel(d), cap: d.cap ?? null, amount_cents: d.amount_cents })) })),
        signups: rows.map((r) => {
          const k: any = byId.get(r.athlete_id) || {};
          return { ...forFamily(r), clinic_key: r.clinic_key, created_at: r.created_at, athlete: { id: r.athlete_id, name: fullName(k), age: k.age ?? null, parent_name: k.parent_name || "", parent_phone: k.parent_phone || "", parent_email: k.parent_email || "", is_example: !!k.is_example } };
        }),
      });
    }

    const user = await userFromRequest(req);
    if (!user) return bad("sign in first", 401);

    if (body.action === "mine") {
      const kids = await myAthletes(user.id);
      const ids = kids.map((k) => k.id);
      let rows: any[] = [];
      if (ids.length) {
        const { data } = await admin.from("clinic_signups").select("*").eq("clinic_key", String(body.clinic || "")).in("athlete_id", ids).in("status", ["pending", "paid"]);
        rows = await Promise.all((data || []).map(refresh));
      }
      return json({
        athletes: kids.map((k) => ({ id: k.id, first_name: k.first_name, last_name: k.last_name, age: k.age })),
        signups: rows.filter((r) => r.status === "paid").map(forFamily),
      });
    }

    if (body.action === "confirm") {
      const { data: s0 } = await admin.from("clinic_signups").select("*").eq("id", String(body.id || "")).maybeSingle();
      if (!s0 || s0.parent_id !== user.id) return bad("sign-up not found", 404);
      const s = await refresh(s0);
      // siblings paid in the same Checkout: move them to paid too (each sends its own staff alert) and name them all
      let group = [s];
      if (s0.stripe_checkout_session_id) {
        const { data: sibs } = await admin.from("clinic_signups").select("*").eq("stripe_checkout_session_id", s0.stripe_checkout_session_id).eq("parent_id", user.id).neq("id", s0.id);
        group = [s, ...(await Promise.all((sibs || []).map(refresh)))];
      }
      const paidOnes = group.filter((g) => g.status === s.status);
      const { data: kids } = await admin.from("athletes").select("id, first_name").in("id", paidOnes.map((g) => g.athlete_id));
      const first = new Map((kids || []).map((k) => [k.id, k.first_name || ""]));
      const names = paidOnes.map((g) => first.get(g.athlete_id) || "").filter(Boolean);
      return json({ ...forFamily(s), first_name: first.get(s.athlete_id) || "", names, total_cents: paidOnes.reduce((n, g) => n + g.amount_cents, 0), clinic_title: s.clinic_title });
    }

    if (body.action === "checkout") {
      const c = await clinicByKey(body.clinic);
      const day = c?.days.find((d) => d.key === String(body.day || ""));
      if (!c || !day) return bad("That clinic day isn't available.", 404);
      if (!isOpen(day)) return bad("Sign-ups for that day are closed.", 409);
      const wanted = [...new Set((Array.isArray(body.athlete_ids) && body.athlete_ids.length ? body.athlete_ids : [body.athlete_id]).map((x) => String(x || "")).filter(Boolean))];
      if (!wanted.length) return bad("pick an athlete", 400);
      if (wanted.length > MAX_AT_ONCE) return bad(`Sign up at most ${MAX_AT_ONCE} athletes at a time.`, 400);
      const mineNow = await myAthletes(user.id);
      const kids = wanted.map((id) => mineNow.find((k) => k.id === id));
      if (kids.some((k) => !k)) return bad("not your athlete", 403);
      const { data: have } = await admin.from("clinic_signups").select("id, athlete_id").in("athlete_id", wanted).eq("day_key", day.key).eq("status", "paid");
      if (have?.length) return json({ already: true, id: have[0].id, athlete_ids: have.map((h) => h.athlete_id) });
      // every athlete in this checkout needs a spot: full when the last one wouldn't fit
      const takenNow = (await takenByDay(c))[day.key] || 0;
      if (isFull(day, takenNow + kids.length - 1)) return bad(isFull(day, takenNow) ? "That day is full. Call or text Valor to get on the waitlist." : "There aren't enough spots left that day for everyone you picked. Call or text Valor.", 409);
      // a few unpaid tries are fine; a pile of them is not
      const { count } = await admin.from("clinic_signups").select("id", { count: "exact", head: true }).eq("parent_id", user.id).eq("status", "pending").gte("created_at", new Date(Date.now() - 3600000).toISOString());
      if ((count || 0) >= 8 * MAX_AT_ONCE) return bad("Too many tries in a row. Wait a bit, or call Valor.", 429);
      const key = Deno.env.get("STRIPE_SECRET_KEY");
      if (!key) return json({ configured: false });

      const { data: rows, error } = await admin.from("clinic_signups").insert(kids.map((a: any) => ({
        clinic_key: c.key, clinic_title: c.title, day_key: day.key, day_label: dayLabel(day),
        athlete_id: a.id, parent_id: user.id, amount_cents: day.amount_cents,
      }))).select("*");
      if (error || !rows?.length) return bad(error?.message || "could not save the sign-up", 500);
      const byAthlete = new Map(rows.map((r: any) => [r.athlete_id, r]));
      const first = byAthlete.get(kids[0]!.id) || rows[0];
      const rowIds = rows.map((r: any) => r.id);
      const origin = appOrigin(req);
      const who = listNames(kids.map((a: any) => fullName(a)));
      // clinic_signup_id stays the first row (what older tooling reads); clinic_signup_ids lists every row in this payment
      const meta = { clinic_signup_id: first.id, clinic_signup_ids: rowIds.join(","), kind: "clinic", clinic: c.key, day: day.key, athlete_id: kids[0]!.id, athletes: String(kids.length) };
      try {
        const session = await stripeClient().checkout.sessions.create({
          mode: "payment",
          customer_email: user.email || undefined,
          line_items: kids.map((a: any) => ({ quantity: 1, price_data: { currency: "usd", unit_amount: day.amount_cents, product_data: { name: `Valor Sports Academy: ${c.title}`, description: `${fullName(a)} · ${dayLabel(day)}` } } })),
          metadata: meta,
          payment_intent_data: { metadata: meta, description: `${c.title} · ${who} · ${dayLabel(day)}`.slice(0, 900) },
          expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // Stripe's minimum is 30 minutes
          success_url: `${origin}/clinic/${encodeURIComponent(c.key)}?done=${first.id}`,
          cancel_url: `${origin}/clinic/${encodeURIComponent(c.key)}?day=${encodeURIComponent(day.key)}&canceled=1`,
        });
        await admin.from("clinic_signups").update({ stripe_checkout_session_id: session.id }).in("id", rowIds);
        return json({ configured: true, url: session.url, id: first.id, ids: rowIds, total_cents: day.amount_cents * kids.length });
      } catch (e) {
        await admin.from("clinic_signups").update({ status: "canceled", updated_at: new Date().toISOString() }).in("id", rowIds);
        return bad(`Stripe error: ${(e as Error).message}`, 502);
      }
    }

    return bad("unknown action", 404);
  } catch (e) {
    console.error(e);
    return bad("server error", 500);
  }
});
