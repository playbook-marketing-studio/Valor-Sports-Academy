import React, { useEffect } from 'react';
import { callFn } from '@/api/supabaseClient';
import { cn } from '@/lib/utils';
import { parseClassDays, perWeek, scheduleFrom, slotDays, slotsFor } from '@/lib/classdays';

/** Starting value for the picker from what's saved, dropping anything this plan can't use. */
export function initialPick(classDays, schedule, plan) {
  const cur = parseClassDays(classDays);
  const slots = slotsFor(schedule, plan?.key);
  const sl = slots.find((s) => s.key === cur.slot) || (slots.length === 1 ? slots[0] : null);
  const ok = sl ? slotDays(sl, schedule) : scheduleFrom(schedule).days;
  return { slot: sl?.key || '', days: cur.days.filter((d) => ok.includes(d)) };
}

/** Ready to save: a time, and the plan's number of days (any number for a plan without one). */
export const pickReady = (pick, plan) => {
  const n = perWeek(plan);
  return !!pick.slot && pick.days.length > 0 && (!n || pick.days.length === n);
};

/** Save through fn class-days (validated on the server against the schedule and the plan). Returns the saved text. */
export async function saveClassDays(athleteId, pick, planKey) {
  const r = await callFn('class-days', { body: { athlete_id: athleteId, days: pick.days, slot: pick.slot, ...(planKey ? { plan_key: planKey } : {}) } });
  return r.class_days;
}

/**
 * Class time first, then that many days (Valor 12/12/2026: pick the plan, then the days and time).
 * Only the times this plan can use show (QB school plans get only QB school); days the chosen time
 * doesn't run are left off. Controlled: value {days, slot}, onChange(next).
 */
export default function ClassDaysPicker({ schedule, plan, value, onChange, name }) {
  const slots = slotsFor(schedule, plan?.key);
  const n = perWeek(plan);
  const sl = slots.find((s) => s.key === value.slot);
  const days = sl ? slotDays(sl, schedule) : [];
  // one time to choose from (QB school): pick it for them
  useEffect(() => {
    if (!value.slot && slots.length === 1) onChange({ ...value, slot: slots[0].key });
  }, [value.slot, slots.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSlot = (key) => {
    const ok = slotDays(slots.find((s) => s.key === key), schedule);
    onChange({ slot: key, days: value.days.filter((d) => ok.includes(d)) });
  };
  const toggle = (d) => {
    const max = n || days.length;
    const xs = value.days;
    const next = xs.includes(d) ? xs.filter((x) => x !== d) : xs.length >= max ? [...xs.slice(1), d] : [...xs, d];
    onChange({ ...value, days: days.filter((x) => next.includes(x)) });
  };
  const exactly = n && days.length === n; // QB school 2x: Tue and Thu, nothing to choose

  return (
    <div className="space-y-3">
      {slots.length > 1 && (
        <div className="space-y-1.5" role="radiogroup" aria-label={`Class time${name ? ` for ${name}` : ''}`}>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Class time</p>
          {slots.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={value.slot === s.key} onClick={() => setSlot(s.key)}
              className={cn('flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border bg-background px-3 py-2 text-left text-sm', value.slot === s.key ? 'border-2 border-primary bg-primary/5' : 'border-border hover:border-primary/40')}>
              <span className="font-semibold">{s.time}</span><span className="text-xs text-muted-foreground">{s.who}</span>
            </button>
          ))}
        </div>
      )}
      {slots.length === 1 && (
        <p className="text-sm"><span className="font-semibold">{slots[0].who || 'Class'}:</span> {slots[0].time}{slotDays(slots[0], schedule).length < scheduleFrom(schedule).days.length ? `, ${slotDays(slots[0], schedule).join(' and ')}` : ''}</p>
      )}
      {sl && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{n ? `Pick ${n} day${n === 1 ? '' : 's'}` : 'Pick the days'}{exactly ? '' : value.days.length ? ` · ${value.days.length} picked` : ''}</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Class days${name ? ` for ${name}` : ''}`}>
            {days.map((d) => (
              <button key={d} type="button" aria-pressed={value.days.includes(d)} onClick={() => toggle(d)}
                className={cn('min-h-[44px] min-w-[60px] rounded-full border px-3 text-sm font-semibold', value.days.includes(d) ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background hover:border-primary/60')}>{d}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
