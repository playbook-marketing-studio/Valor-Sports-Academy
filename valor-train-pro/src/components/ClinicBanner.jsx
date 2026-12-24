import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Megaphone, X } from 'lucide-react';
import { CLINIC_PAGES, clinicFn, money } from '@/lib/clinic';

const hideKey = (k) => `vtp-clinic-banner-hide:${k}`;
const hidden = (k) => { try { return localStorage.getItem(hideKey(k)) === '1'; } catch { return false; } };

/**
 * The clinic on the app's Home (Omar 12/21/2026: "add a banner on the app about it and allow current athletes and
 * parents to sign up"). Families already in the app never saw the Instagram link, so this is their way in: it opens
 * the same /clinic/<key> page, where their athletes are already listed.
 * Shows only while a day is still open with room, so it takes itself down when sign-ups close. Once someone on the
 * login is signed up it says so instead of selling. The X hides it on this device (not while someone is signed up).
 */
export default function ClinicBanner({ clinicKey = 'oline' }) {
  const copy = CLINIC_PAGES[clinicKey]?.banner;
  const [info, setInfo] = useState(null);
  const [mine, setMine] = useState(null);
  const [gone, setGone] = useState(() => hidden(clinicKey));

  useEffect(() => {
    if (!copy) return undefined;
    let stop = false;
    clinicFn({ action: 'info', clinic: clinicKey }).then((r) => !stop && setInfo(r)).catch(() => {});
    clinicFn({ action: 'mine', clinic: clinicKey }).then((r) => !stop && setMine(r)).catch(() => {});
    return () => { stop = true; };
  }, [clinicKey, copy]);

  if (!copy || !info) return null;
  const open = info.days.filter((d) => d.open && !d.full);
  const going = (mine?.signups || []).map((s) => {
    const a = mine.athletes.find((k) => k.id === s.athlete_id);
    const d = info.days.find((x) => x.key === s.day_key);
    return a && d ? `${a.first_name}: ${d.name}, ${d.time}` : null;
  }).filter(Boolean);
  if (!open.length && !going.length) return null;
  if (gone && !going.length) return null;

  const price = open[0] ? money(open[0].amount_cents) : '';
  const sameTime = open.length > 0 && open.every((d) => d.time === open[0].time);
  const hide = () => { try { localStorage.setItem(hideKey(clinicKey), '1'); } catch { /* private mode */ } setGone(true); };

  return (
    <div className="relative rounded-xl border border-primary/60 bg-primary/5 p-4">
      {!going.length && (
        <button type="button" onClick={hide} aria-label="Hide the clinic card" className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-primary/10 hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      )}
      <div className="flex items-start gap-3 pr-8">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Megaphone className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{copy.kicker}</p>
          <p className="font-display text-2xl leading-tight">{copy.title}</p>
        </div>
      </div>
      {going.length > 0 && (
        <ul className="mt-3 space-y-1">
          {going.map((g) => <li key={g} className="flex items-start gap-2 text-sm font-semibold"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {g}</li>)}
        </ul>
      )}
      {open.length > 0 && (
        <>
          <ul className="mt-3 space-y-1 text-sm">
            {open.map((d) => <li key={d.key}><span className="font-semibold">{d.name}</span>{sameTime ? '' : `, ${d.time}`}{d.grades ? ` · ${d.grades}` : ''}</li>)}
          </ul>
          <p className="mt-1 text-sm text-muted-foreground">{sameTime ? `${open[0].time}. ` : ''}One hour, {price} per athlete.</p>
          <Link to={`/clinic/${clinicKey}`} className="mt-3 flex h-12 w-full items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground transition hover:bg-primary/90">
            {going.length ? 'Sign up another athlete' : copy.cta}
          </Link>
        </>
      )}
    </div>
  );
}
