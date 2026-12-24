import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, CheckCircle2, ChevronLeft, Loader2, Plus } from 'lucide-react';
import { callFn } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { cn } from '@/lib/utils';
import { VALOR_EMAIL, VALOR_PHONE } from '@/lib/valor';
import { CLINIC_PAGES, clinicFn, forgetClinic, money, rememberClinic } from '@/lib/clinic';
import GetStarted, { WhoIsTraining } from '@/components/GetStarted';
import { useMyWaivers } from '@/components/RequireWaiver';
import { SignWaiverForm } from '@/components/waiver/Waiver';
import PublicLayout from './PublicLayout';

/**
 * One link for a clinic (Omar 12/14/2026: the O-line clinic, sent from an Instagram auto-DM).
 * /clinic/:key            → the days, each with its date, time, grades and price
 * /clinic/:key?day=K      → that day: create a login or log in (both come back here), pick the athlete
 *                           (or add one), sign the waiver if they're new, then Stripe Checkout for that day only.
 *                           Siblings on the same day: pick them all and pay once (12/23/2026), when fn clinic says multi
 * /clinic/:key?done=ID    → Stripe's success page: "You're in", and "Sign up another athlete" for a sibling
 * Works signed out. No plan list on the way, and the clinic never becomes class credit (fn clinic).
 */
export default function Clinic() {
  const { key } = useParams();
  const [params, setParams] = useSearchParams();
  const { isAuthenticated, user } = useAuth();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr(''); setInfo(null);
    clinicFn({ action: 'info', clinic: key }).then(setInfo)
      .catch((e) => setErr(/fetch|network|load failed/i.test(e.message) ? "We couldn't load the clinic. Check your connection and try again." : e.message));
  }, [key]);

  const doneId = params.get('done');
  const day = info?.days.find((d) => d.key === params.get('day')) || null;
  const pickDay = (k) => setParams(k ? { day: k } : {});

  if (err) {
    return (
      <PublicLayout title={/connection/.test(err) ? 'Something went wrong' : 'Clinic sign-ups are closed'} subtitle={err}>
        <p className="text-sm">Questions? Call or text Valor at {VALOR_PHONE}, or email {VALOR_EMAIL}.</p>
      </PublicLayout>
    );
  }
  if (!info) return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (doneId && isAuthenticated) return <Done clinicKey={key} id={doneId} />;

  const page = !day ? CLINIC_PAGES[key] : null;
  const top = page?.photo ? (
    <div className="mb-5 overflow-hidden rounded-[22px] border border-border">
      <img src={page.photo} alt={page.photoAlt || ''} width={900} height={688} className="aspect-[900/688] w-full object-cover" />
    </div>
  ) : null;
  return (
    <PublicLayout title={page?.headline || info.title} subtitle={page?.sub || info.blurb} top={top}>
      {!day ? (
        <>
          {page && <ClinicPitch page={page} days={info.days} />}
          <DayList days={info.days} onPick={pickDay} canceled={!!params.get('canceled')} cta={page?.cta} />
        </>
      ) : (
        <div className="space-y-5">
          <button type="button" onClick={() => pickDay(null)} className="-ml-1 flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-4 w-4" /> All days
          </button>
          <DaySummary day={day} />
          {params.get('canceled') && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Payment not finished. Nothing was charged.</p>}
          {!day.open || day.full ? (
            <p className="text-sm">{day.full ? 'This day is full.' : 'Sign-ups for this day are closed.'} Call or text Valor at {VALOR_PHONE}.</p>
          ) : !isAuthenticated ? (
            <SignInFirst clinicKey={key} day={day} />
          ) : user?.role === 'admin' ? (
            <p className="text-sm text-muted-foreground">You're signed in as staff, so there's nothing to pay here. <Link to="/admin/clinic" className="font-medium text-primary underline">See who signed up</Link>.</p>
          ) : (
            <WhoIsComing clinicKey={key} day={day} multi={!!info.multi} />
          )}
        </div>
      )}
    </PublicLayout>
  );
}

const ptHour = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(':00', '');

function ClinicPitch({ page, days }) {
  const cap = days.find((d) => typeof d.cap === 'number' && d.cap > 0)?.cap;
  return (
    <div className="mb-5 space-y-4">
      <p className="text-[15px] leading-relaxed">{page.body}</p>
      <ul className="space-y-2">
        {page.points.map((p) => (
          <li key={p} className="flex items-start gap-2.5 text-sm font-semibold">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-3 w-3" /></span>{p}
          </li>
        ))}
      </ul>
      <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-semibold text-primary">{cap ? `${cap} spots per day. ` : ''}{page.oneTime}</p>
    </div>
  );
}

function DayList({ days, onPick, canceled, cta }) {
  if (!days.length) return <p className="text-sm">No days are open right now. Call or text Valor at {VALOR_PHONE}.</p>;
  return (
    <div className="space-y-3">
      {canceled && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Payment not finished. Nothing was charged.</p>}
      <p className="text-sm font-semibold">Pick your athlete's day</p>
      {days.map((d) => {
        const off = !d.open || d.full;
        return (
          <button key={d.key} type="button" disabled={off} onClick={() => onPick(d.key)}
            className={cn('w-full rounded-2xl border p-4 text-left transition', off ? 'border-border opacity-60' : 'border-primary/60 bg-primary/5 hover:border-primary active:scale-[.99]')}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-2xl leading-tight">{d.name}</p>
                <p className="mt-0.5 text-sm">{d.time}</p>
                {d.grades && <p className="mt-1 text-sm font-semibold text-primary">{d.grades}</p>}
              </div>
              <p className="shrink-0 font-display text-2xl">{money(d.amount_cents)}</p>
            </div>
            <p className={cn('mt-3 rounded-full py-2.5 text-center text-sm font-semibold', off ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground')}>
              {d.full ? 'Full' : !d.open ? 'Sign-ups closed' : cta || `Sign up for ${d.name.split(',')[0]}`}
            </p>
          </button>
        );
      })}
      <p className="pt-1 text-xs text-muted-foreground">{money(days[0].amount_cents)} per athlete, paid once. Two athletes on the same day? Pick them both and pay together. Different grades? Sign up one day, then the other.{days[0].closes_at ? ` Sign-ups close at ${ptHour(days[0].closes_at)} the day of.` : ''}</p>
    </div>
  );
}

function DaySummary({ day }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-primary/60 bg-primary/5 p-4">
      <CalendarDays className="mt-1 h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="font-display text-xl leading-tight">{day.name}, {day.time}</p>
        {day.grades && <p className="text-sm font-semibold text-primary">{day.grades}</p>}
      </div>
      <p className="shrink-0 font-display text-xl">{money(day.amount_cents)}</p>
    </div>
  );
}

function SignInFirst({ clinicKey, day }) {
  const back = encodeURIComponent(`/clinic/${clinicKey}?day=${day.key}`);
  return (
    <div className="space-y-2">
      <p className="text-sm">Make a free Valor login to sign up and pay. Already use the Valor app? Log in.</p>
      <Button asChild className="h-12 w-full"><Link to={`/register?returnTo=${back}`}>Create a login</Link></Button>
      <Button asChild variant="outline" className="h-12 w-full"><Link to={`/login?returnTo=${back}`}>I have a login</Link></Button>
      <p className="text-xs text-muted-foreground">You'll come right back here to finish.</p>
    </div>
  );
}

const listNames = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function WhoIsComing({ clinicKey, day, multi }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [mine, setMine] = useState(null);
  const [picks, setPicks] = useState([]);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: waivers } = useMyWaivers();

  // after a load: keep what's still pickable; with one athlete left to sign up, pick them (an athlete just added is picked too)
  const load = useCallback((alsoPick) => clinicFn({ action: 'mine', clinic: clinicKey }).then((m) => {
    const before = alsoPick ? new Set((alsoPick.before || []).map((a) => a.id)) : null;
    setMine(m);
    const free = m.athletes.filter((a) => !m.signups.some((s) => s.athlete_id === a.id && s.day_key === day.key));
    const fresh = before ? free.filter((a) => !before.has(a.id)).map((a) => a.id) : [];
    setPicks((p) => {
      const kept = p.filter((id) => free.some((a) => a.id === id));
      const next = multi ? [...new Set([...kept, ...fresh])] : (fresh.length ? fresh.slice(0, 1) : kept.slice(0, 1));
      return next.length ? next : free.length === 1 ? [free[0].id] : [];
    });
  }).catch((e) => { toast({ title: 'Could not load your athletes', description: e.message }); setMine({ athletes: [], signups: [] }); }), [clinicKey, day.key, multi]);
  useEffect(() => { load(); }, [load]);

  const added = async () => { setAdding(false); await qc.invalidateQueries({ queryKey: ['waiver-mine'] }); await load({ before: mine?.athletes || [] }); };
  if (!mine) return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const copy = { title: "Who's coming?", blurb: `Add your athlete for ${day.name}${day.grades ? ` (${day.grades})` : ''}.`, cta: 'Next' };
  if (!mine.athletes.length) { rememberClinic(`/clinic/${clinicKey}?day=${day.key}`); return <GetStarted onAdded={added} copy={copy} />; }

  const signedUp = (a) => mine.signups.some((s) => s.athlete_id === a.id && s.day_key === day.key);
  const chosen = mine.athletes.filter((a) => picks.includes(a.id));
  const waiverOf = (id) => (waivers?.athletes || []).find((a) => a.id === id);
  // one waiver at a time: the first picked athlete who still needs one
  const toSign = waivers?.waiver ? chosen.find((a) => { const w = waiverOf(a.id); return w && !w.signature && w.must_sign; }) : null;
  const w = toSign ? waiverOf(toSign.id) : null;
  const names = chosen.map((a) => a.first_name);
  const canAdd = mine.athletes.length < 4;

  const toggle = (id) => {
    setAdding(false);
    setPicks((p) => (multi ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));
  };
  const pay = async () => {
    setBusy(true);
    try {
      const ids = chosen.map((a) => a.id);
      const r = await clinicFn({ action: 'checkout', clinic: clinicKey, day: day.key, athlete_id: ids[0], ...(multi ? { athlete_ids: ids } : {}) });
      if (r.already) { toast({ title: `${chosen.length === 1 ? `${names[0]} is` : 'Someone you picked is'} already signed up for ${day.name}` }); await load(); setBusy(false); return; }
      if (r.configured === false) { toast({ title: 'Online payment is not set up yet', description: `Call or text Valor at ${VALOR_PHONE}.` }); setBusy(false); return; }
      window.location.href = r.url;
    } catch (e) {
      toast({ title: 'Could not start payment', description: e.message });
      setBusy(false);
    }
  };
  const sign = async (p) => {
    await callFn('waiver', { body: { action: 'sign', athlete_id: toSign.id, ...p } });
    await qc.invalidateQueries({ queryKey: ['waiver-mine'] });
  };
  const several = multi && mine.athletes.filter((a) => !signedUp(a)).length > 1;

  return (
    <div className="space-y-4">
      <div className="space-y-2" role={multi ? 'group' : 'radiogroup'} aria-label="Who's coming">
        <p className="text-sm font-semibold">Who's coming?{several && <span className="font-normal text-muted-foreground"> Pick everyone coming this day.</span>}</p>
        {mine.athletes.map((a) => {
          const done = signedUp(a);
          const on = picks.includes(a.id);
          return (
            <button key={a.id} type="button" {...(multi ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on })} disabled={done} onClick={() => toggle(a.id)}
              className={cn('flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border px-4 text-left text-sm font-semibold transition',
                done ? 'border-border text-muted-foreground' : on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background hover:border-primary/60')}>
              <span>{[a.first_name, a.last_name].filter(Boolean).join(' ')}</span>
              {done ? <span className="flex items-center gap-1 text-xs font-semibold text-success"><CheckCircle2 className="h-4 w-4" /> Signed up</span>
                : on && multi ? <Check className="h-4 w-4 shrink-0" /> : null}
            </button>
          );
        })}
        {!adding && canAdd && <button type="button" onClick={() => { setAdding(true); if (!multi) setPicks([]); }} className="flex min-h-[44px] items-center gap-1 text-sm font-medium text-primary"><Plus className="h-4 w-4" /> Add another athlete</button>}
      </div>

      {adding && <WhoIsTraining onAdded={added} copy={copy} />}

      {!adding && toSign && (
        <div className="space-y-3 border-t border-border pt-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Before you pay</p>
            <h2 className="font-display text-2xl">Sign {toSign.first_name}'s waiver</h2>
            <p className="mt-1 text-sm text-muted-foreground">Every athlete at Valor needs one on file. Read it through, then sign at the bottom.</p>
          </div>
          <SignWaiverForm key={toSign.id} waiver={waivers.waiver} athlete={w} defaultName={w.own_login ? [w.first_name, w.last_name].filter(Boolean).join(' ') : (user?.full_name || '')} onSign={sign} />
        </div>
      )}

      {!adding && chosen.length > 0 && !toSign && (
        <div className="space-y-1.5">
          <Button className="h-12 w-full text-base" disabled={busy} onClick={pay}>
            {busy ? 'One moment…' : `Pay ${money(day.amount_cents * chosen.length)} for ${listNames(names)}`}
          </Button>
          {chosen.length > 1 && <p className="text-center text-xs text-muted-foreground">{money(day.amount_cents)} each, one payment.</p>}
        </div>
      )}
      {!chosen.length && !adding && mine.athletes.every(signedUp) && (
        <p className="text-sm">Everyone on your login is signed up for {day.name}.{canAdd && <> <button type="button" className="font-medium text-primary underline" onClick={() => setAdding(true)}>Add another athlete</button></>}</p>
      )}
    </div>
  );
}

/** Stripe's success page. Stripe can take a moment to say "paid", so check again a few times. */
function Done({ clinicKey, id }) {
  const [s, setS] = useState(null);
  const [tries, setTries] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stop = false;
    clinicFn({ action: 'confirm', id }).then((r) => {
      if (stop) return;
      setS(r);
      if (r.status === 'paid') forgetClinic();
      if (r.status === 'pending' && tries < 6) setTimeout(() => !stop && setTries((n) => n + 1), 2000);
    }).catch((e) => !stop && setErr(e.message));
    return () => { stop = true; };
  }, [id, tries]);

  if (err) {
    return (
      <PublicLayout title="We couldn't find that sign-up" subtitle={err}>
        <p className="text-sm">If you paid, your receipt is in your email. Questions? Call or text Valor at {VALOR_PHONE}.</p>
      </PublicLayout>
    );
  }
  if (!s || (s.status === 'pending' && tries < 6)) return <div className="flex flex-col items-center gap-3 py-24 text-sm text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /> Checking your payment…</div>;
  if (s.status !== 'paid') {
    return (
      <PublicLayout title={s.status === 'pending' ? 'Payment still processing' : 'Payment not finished'} subtitle={s.status === 'pending' ? 'Your bank is taking a moment. Your receipt comes by email when it goes through.' : 'Nothing was charged.'}>
        <Button asChild className="w-full"><Link to={`/clinic/${clinicKey}`}>Back to the clinic</Link></Button>
      </PublicLayout>
    );
  }
  return (
    <PublicLayout title="You're in">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" />
        <div className="text-sm">
          <p className="font-semibold">{s.names?.length > 1 ? `${listNames(s.names)} are` : `${s.first_name} is`} signed up for the {s.clinic_title}.</p>
          <p className="mt-1">{s.day_label}</p>
          <p className="mt-2 text-muted-foreground">Your receipt is on its way to your email. See you there! Questions? Call or text Valor at {VALOR_PHONE}.</p>
        </div>
      </div>
      <Button asChild className="mt-5 h-12 w-full"><Link to={`/clinic/${clinicKey}`}>Sign up another athlete</Link></Button>
      <Button asChild variant="outline" className="mt-2 w-full"><Link to="/">Open the Valor app</Link></Button>
    </PublicLayout>
  );
}
