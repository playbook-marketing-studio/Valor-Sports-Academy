import React, { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { supabase } from '@/api/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { useViewAs } from '@/lib/ViewAsContext';
import { enrolledIds } from '@/lib/valor';
import { currentSub } from '@/lib/autopay';
import { describeClassDays, fitsPlan } from '@/lib/classdays';
import { todayPT } from '@/lib/dates';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import ClassDaysPicker, { initialPick, pickReady, saveClassDays } from '@/components/ClassDaysPicker';

/**
 * This login's athletes who still need class days (Valor 12/12/2026: every family picks days + a time before the
 * Jan 1 renewal). Needs days = on a plan (autopay, a paid pack, or a program) and class_days is empty, or, on
 * autopay, doesn't fit the plan (wrong number of days, a time the plan can't use, a day that time doesn't run).
 */
export function useClassDaysTodo() {
  const { user } = useAuth();
  const viewAs = useViewAs();
  const family = !!user && user.role !== 'admin' && user.role !== 'renter' && !viewAs.isActive;
  return useQuery({
    queryKey: ['class-days-todo', user?.id],
    enabled: family,
    staleTime: 0,
    retry: 1,
    queryFn: async () => {
      const kids = (await base44.entities.Athlete.list('first_name', 20)).filter((k) => !k.archived_at);
      const ids = kids.map((k) => k.id);
      const [{ data: st }, { data: subs }, onPlan] = await Promise.all([
        supabase.from('settings').select('key, value').in('key', ['class_schedule', 'enrollment']),
        ids.length ? supabase.from('subscriptions').select('athlete_id, plan_key, status').in('athlete_id', ids).in('status', ['active', 'past_due']) : { data: [] },
        enrolledIds(ids),
      ]);
      const map = Object.fromEntries((st || []).map((r) => [r.key, r.value]));
      const schedule = map.class_schedule || null;
      const items = map.enrollment?.items || [];
      const todo = kids.flatMap((k) => {
        const sub = currentSub((subs || []).filter((s) => s.athlete_id === k.id));
        const plan = sub ? items.find((i) => i.key === sub.plan_key) || null : null;
        if (!sub && !onPlan.has(k.id)) return []; // not training yet: the plan picker asks for days at checkout
        const ok = k.class_days && (sub ? fitsPlan(k.class_days, schedule, plan) : true);
        return ok ? [] : [{ athlete: k, plan }];
      });
      return { todo, schedule, setting: schedule || {} };
    },
  });
}

/** 'off' | 'prompt' (Not now for this app visit) | 'block'. block_from (YYYY-MM-DD, Pacific) turns prompt into block on that day. */
export function classDaysMode(setting = {}) {
  const mode = ['off', 'prompt', 'block'].includes(setting.required) ? setting.required : 'prompt';
  if (mode === 'prompt' && /^\d{4}-\d{2}-\d{2}$/.test(setting.block_from || '') && todayPT() >= setting.block_from) return 'block';
  return mode;
}

const laterKey = (uid) => `vtp-days-later-${uid}`;
const readLater = (uid) => { try { return sessionStorage.getItem(laterKey(uid)) === '1'; } catch { return false; } };
const saveLater = (uid) => { try { sessionStorage.setItem(laterKey(uid), '1'); } catch { /* private mode: ask again */ } };

/** Before Home and the workouts: "Pick X's class days". Account and Messages are never behind it. If the check fails, the app opens. */
export default function RequireClassDays() {
  const { user } = useAuth();
  const viewAs = useViewAs();
  const qc = useQueryClient();
  const { data, isLoading, isError } = useClassDaysTodo();
  const [later, setLater] = useState(() => (user ? readLater(user.id) : false));
  if (!user || user.role === 'admin' || user.role === 'renter' || viewAs.isActive || isError) return <Outlet />;
  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const mode = classDaysMode(data?.setting);
  const todo = data?.todo || [];
  if (mode === 'off' || !todo.length || (mode === 'prompt' && later)) return <Outlet />;
  const canSkip = mode === 'prompt';
  const skip = () => { saveLater(user.id); setLater(true); };
  return <PickScreen key={todo[0].athlete.id} item={todo[0]} count={todo.length} schedule={data.schedule} canSkip={canSkip} onSkip={skip}
    onSaved={() => qc.invalidateQueries({ queryKey: ['class-days-todo'] })} />;
}

export function PickScreen({ item, count, schedule, canSkip, onSkip, onSaved }) {
  const { athlete: a, plan } = item;
  const [pick, setPick] = useState(() => initialPick(a.class_days, schedule, plan));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const v = await saveClassDays(a.id, pick, plan?.key);
      toast({ title: 'Saved', description: `The coaches will see ${a.first_name} on ${describeClassDays(v, schedule)}.` });
      onSaved();
    } catch (e) {
      toast({ title: 'Could not save the days', description: e.message });
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-xl space-y-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><CalendarDays className="h-6 w-6" /></div>
        {canSkip && <button type="button" onClick={onSkip} className="rounded-full border border-border px-4 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground">Not now</button>}
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">{count > 1 ? `1 of ${count} athletes` : 'One quick thing'}</p>
        <h1 className="mt-1 font-display text-3xl">Pick {a.first_name}'s class days</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {a.class_days ? `${a.first_name} is down for ${describeClassDays(a.class_days, schedule)}, which doesn't match ${plan ? `the ${plan.name} plan` : 'the plan'}. ` : ''}
          Choose a class time and the days {a.first_name} comes, so the coaches know who's coming. You can change it any time on Home.
        </p>
        {plan && <p className="mt-2 text-sm"><span className="font-semibold">Plan:</span> {plan.name}</p>}
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <ClassDaysPicker schedule={schedule} plan={plan} value={pick} onChange={setPick} name={a.first_name} />
      </div>
      <Button className="h-12 w-full" disabled={!pickReady(pick, plan) || busy} onClick={save}>{busy ? 'Saving…' : 'Save days'}</Button>
      <p className="text-center text-xs text-muted-foreground">Your account and payments are in <Link to="/account" className="text-primary underline">Account</Link>.</p>
      {canSkip && <button type="button" onClick={onSkip} className="w-full text-center text-sm text-muted-foreground underline">Not now, take me to the app</button>}
    </div>
  );
}

