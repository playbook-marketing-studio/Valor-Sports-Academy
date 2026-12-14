// Monthly autopay (Stripe subscription), charged on the 1st. Server rules: supabase/functions/_shared/billing.ts.
import { callFn } from '@/api/supabaseClient';
import { toast } from '@/components/ui/use-toast';
import { VALOR_PHONE } from '@/lib/valor';

export const isMonthlyItem = (item) => item?.billing === 'monthly';
/** Months before a parent can cancel: the plan's own commitment_months when set (QB school: 0), else the shared one. Same rule as the server's commitmentFor. */
export function commitmentFor(item, monthly = {}) {
  const own = item?.commitment_months;
  if (own !== undefined && own !== null && own !== '' && Number.isFinite(Number(own))) return Math.max(0, Number(own));
  return Number(monthly.commitment_months ?? 3);
}
/** Same, from a subscription row and the enrollment settings. */
export const subCommitment = (sub, cfg) => commitmentFor((cfg?.items || []).find((i) => i.key === sub?.plan_key), cfg?.monthly);
export const money = (c) => `$${((c || 0) / 100).toFixed((c || 0) % 100 ? 2 : 0)}`;
export const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const TZ = 'America/Los_Angeles';
const monthName = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long' }).format(d);
const ptDay = (d) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric' }).format(d));

export const AUTOPAY_STATUS = {
  active: { label: 'Autopay on', cls: 'bg-success-surface text-success' },
  ending: { label: 'Ends this month', cls: 'bg-warning-surface text-warning' },
  past_due: { label: 'Past due', cls: 'bg-danger-surface text-danger' },
  canceled: { label: 'Autopay ended', cls: 'bg-muted text-muted-foreground' },
  pending: { label: 'Waiting for card', cls: 'bg-muted text-muted-foreground' },
  expired: { label: 'Not finished', cls: 'bg-muted text-muted-foreground' },
};

/** What happens today in the 'none' first-month mode: nothing (card saved), or the optional card-check fee. */
const cardSavedToday = (monthly = {}) => Number(monthly.first_fee_cents) > 0
  ? `${money(Math.max(50, Number(monthly.first_fee_cents)))} today to put the card on file`
  : 'nothing today, the card is just saved';

/** First-month rules for this athlete: a kid the family added in the app pays the rest of this month (prorated). */
export const monthlyFor = (athlete, monthly = {}) => (athlete?.app_signup_at ? { ...monthly, first_month: 'prorate' } : monthly);

/** The one-line terms shown before someone starts autopay. */
export function autopayTerms(item, monthly = {}) {
  const now = new Date();
  const commit = commitmentFor(item, monthly);
  const first = ptDay(now) === 1
    ? `${money(item.amount_cents)} today for ${monthName(now)}`
    : monthly.first_month === 'half'
      ? `half price (${money(Math.round(item.amount_cents / 2))}) for the rest of ${monthName(now)}`
      : monthly.first_month === 'none'
        ? `${cardSavedToday(monthly)} (${monthName(now)} is already paid)`
        : `a prorated first payment for the rest of ${monthName(now)}`;
  const line = `${first}, then ${money(item.amount_cents)} on the 1st of every month.${commit ? ` ${commit}-month commitment, no cancellation fee.` : ''}`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** One sentence for the parent Home "Set up your monthly plan" card: follows settings.enrollment.monthly.first_month. */
export function firstMonthNote(monthly = {}) {
  const now = new Date();
  if (ptDay(now) === 1) return `Charged on the 1st of each month, starting today for ${monthName(now)}.`;
  if (monthly.first_month === 'none') return Number(monthly.first_fee_cents) > 0
    ? `Charged on the 1st of each month. Today is just ${money(Math.max(50, Number(monthly.first_fee_cents)))} to put the card on file; ${monthName(now)} is already paid.`
    : `Charged on the 1st of each month. Nothing is charged today, your card is just saved; ${monthName(now)} is already paid.`;
  if (monthly.first_month === 'half') return 'Charged on the 1st of each month; this month is half price.';
  return 'Charged on the 1st of each month; this month is prorated.';
}

/**
 * The monthly plan that matches the athlete's roster season + days a week (Corey's sheet), so a family
 * coming off UpperHand gets one tap: in-season 1x/2x, off-season 3x. Anything else: null (they pick).
 */
export function suggestedPlanKey(athlete, cfg) {
  const freq = parseInt(String(athlete?.frequency || ''), 10);
  const key = athlete?.season === 'in_season' && (freq === 1 || freq === 2) ? `inseason_${freq}x`
    : athlete?.season === 'off_season' && freq === 3 ? 'offseason_3x' : null;
  return key && cfg?.items?.some((x) => x.key === key && isMonthlyItem(x)) ? key : null;
}

/** The athlete's current autopay (active, past due or ending), else null. */
export const currentSub = (subs) => (subs || []).find((s) => s.status === 'active' || s.status === 'past_due') || null;

async function act(action, subscriptionId) {
  return callFn('staff', { body: { action, subscription_id: subscriptionId } });
}
export async function openBillingPortal(sub) {
  try {
    const r = await act('billing_portal', sub.id);
    if (r.url) window.location.href = r.url;
  } catch (e) { toast({ title: 'Could not open the card page', description: e.message }); }
}
export async function setAutopayCancel(sub, cancel) {
  try {
    await act(cancel ? 'cancel_autopay' : 'resume_autopay', sub.id);
    toast({ title: cancel ? 'Autopay stops after this month' : 'Autopay is back on', description: cancel ? `No more charges after ${fmtDay(sub.current_period_end)}. Classes stay until then.` : `Next charge ${fmtDay(sub.current_period_end)}.` });
    return true;
  } catch (e) {
    toast({ title: cancel ? "Can't cancel yet" : 'Could not change autopay', description: e.message || `Call or text ${VALOR_PHONE}.` });
    return false;
  }
}

const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3 ^ 1 && n % 10) || 0] || 'th'}`;
const fmtPT = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(d);
const nextFirst = (now) => { const y = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric' }).format(now)); const m = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'numeric' }).format(now)); return new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1, 17)); };

/** Terms for the staff-side first-charge choice: 'first' | 'now' | 'date' (+ 'YYYY-MM-DD'). */
export function firstChargeTerms(item, monthly = {}, choice = 'first', date = '') {
  const now = new Date();
  const amt = money(item.amount_cents);
  const feeCents = Number(monthly.first_fee_cents) > 0 ? Math.max(50, Number(monthly.first_fee_cents)) : 0;
  const today = feeCents ? `${money(feeCents)} today to put the card on file` : 'Nothing today, the card is saved';
  const commit = commitmentFor(item, monthly);
  const tail = commit ? ` ${commit}-month commitment, no cancellation fee.` : '';
  if (ptDay(now) === 1 && choice !== 'date') return `${amt} today for ${monthName(now)}, then ${amt} on the 1st of every month.${tail}`;
  if (choice === 'now') return `${amt} today for the rest of ${monthName(now)}, then ${amt} on the 1st of every month.${tail}`;
  if (choice === 'date') {
    if (!date) return 'Pick the date of the first full payment. The card goes on file today.';
    const [y, m, d] = date.split('-').map(Number);
    return `${today}, then ${amt} on ${fmtPT(new Date(Date.UTC(y, m - 1, d, 17)))} and the ${ordinal(d)} of every month after.${tail}`;
  }
  return `${today} (${monthName(now)} is already paid), then ${amt} on ${fmtPT(nextFirst(now))} and the 1st of every month.${tail}`;
}
