import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { firstWeek, saveCoachLog } from '@/lib/programs';
import { athleteName } from '@/lib/valor';
import { latestMaxes } from '@/lib/maxes';
import { cn } from '@/lib/utils';
import { todayPT, weekdayOf } from '@/lib/dates';

/** The workbook's Monday/Wednesday/Day-N Log tabs: one program day + week, every athlete on it, weight used per exercise. */
export default function ClassLog() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [templates, setTemplates] = useState([]);
  const templateId = params.get('program') || '';
  const dayKey = params.get('day') || '';
  const week = Number(params.get('week') || 0);
  const [rows, setRows] = useState(null); // [{ workout, athlete, log, maxes }]
  const [vals, setVals] = useState({});   // `${workoutId}|${exercise}` → weight
  const [saved, setSaved] = useState({});

  useEffect(() => { supabase.from('program_templates').select('id, name, weeks, days').order('created_at').then(({ data }) => setTemplates(data || [])); }, []);
  const tpl = templates.find((t) => t.id === templateId);
  const set = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  // Open on what's happening now: a program with a class today, today's day, and the program's current week.
  useEffect(() => {
    if (!templates.length) return;
    (async () => {
      let tid = templateId;
      const ymd = todayPT();
      if (!tid) {
        const { data: ws } = await supabase.from('workouts').select('template_id').eq('date', ymd).not('template_id', 'is', null).limit(1);
        tid = ws?.[0]?.template_id || templates[0].id;
      }
      const t = templates.find((x) => x.id === tid) || templates[0];
      const p = new URLSearchParams(params); p.set('program', t.id);
      if (!params.get('week')) {
        const { data: asg } = await supabase.from('program_assignments').select('start_date').eq('template_id', t.id).order('start_date').limit(1);
        const start = asg?.[0]?.start_date;
        const wk = start ? Math.floor((new Date(ymd + 'T12:00:00Z') - new Date(start + 'T12:00:00Z')) / (7 * 86400000)) + 1 : 1;
        p.set('week', String(Math.min(t.weeks, Math.max(firstWeek(t), wk))));
      }
      if (!params.get('day')) {
        const wd = weekdayOf(ymd); // 1 = Monday
        const sorted = [...t.days].sort((a, b) => a.weekday - b.weekday);
        // today's class, else the most recent one this week (logging after class), else the week's first
        const pick = t.days.find((d) => d.weekday === wd) || [...sorted].reverse().find((d) => d.weekday < wd) || sorted[0];
        p.set('day', pick.key);
      }
      if (p.toString() !== params.toString()) setParams(p, { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templates, templateId]);

  const load = useCallback(async () => {
    if (!templateId || !dayKey || !week) return setRows(null);
    setRows(undefined);
    const { data: ws } = await supabase.from('workouts').select('*, athlete:athletes(id, first_name, last_name)').eq('template_id', templateId).eq('day_key', dayKey).eq('week', week).order('date');
    const ids = (ws || []).map((w) => w.id);
    const aids = [...new Set((ws || []).map((w) => w.athlete_id))];
    const [{ data: logs }, { data: maxes }] = await Promise.all([
      ids.length ? supabase.from('workout_logs').select('*').in('workout_id', ids).eq('owner_id', user.id) : { data: [] },
      aids.length ? supabase.from('one_rep_maxes').select('*').in('athlete_id', aids) : { data: [] },
    ]);
    const v = {};
    (logs || []).forEach((l) => (l.logged_exercises || []).forEach((e) => { if (e.weight != null) v[`${l.workout_id}|${e.name}`] = String(e.weight); }));
    setVals(v); setSaved({});
    setRows((ws || []).map((w) => ({ workout: w, athlete: w.athlete, maxes: latestMaxes(maxes || [], w.athlete_id) })));
  }, [templateId, dayKey, week, user.id]);
  useEffect(() => { load(); }, [load]);

  const exercises = useMemo(() => {
    const names = []; (rows || []).forEach((r) => r.workout.exercises.forEach((e) => { if (!names.find((n) => n.name === e.name)) names.push(e); }));
    return names;
  }, [rows]);

  const saveRow = async (r) => {
    const entries = Object.fromEntries(r.workout.exercises.map((e) => [e.name, { weight: vals[`${r.workout.id}|${e.name}`] ? Number(vals[`${r.workout.id}|${e.name}`]) : null }]));
    if (!Object.values(entries).some((v) => v.weight != null)) return;
    setSaved((s) => ({ ...s, [r.workout.id]: 'saving' }));
    try {
      await saveCoachLog(r.workout, user.id, entries);
      setSaved((s) => ({ ...s, [r.workout.id]: 'saved' }));
    } catch (e) {
      setSaved((s) => ({ ...s, [r.workout.id]: 'error' }));
      toast({ title: `Could not save ${athleteName(r.athlete)}`, description: e.message });
    }
  };
  // gray hint: the kid's target weight from their own max, else the target as written ("x10", "Bodyweight")
  const hint = (ex, maxes) => (ex.intensity && maxes[ex.name] ? `${Math.round((maxes[ex.name] * ex.intensity) / 100)}` : ex.intensity ? `${ex.intensity}%` : (ex.target || 'lb'));
  const status = (id) => saved[id] === 'saving' ? <span className="text-muted-foreground">Saving…</span>
    : saved[id] === 'saved' ? <span className="inline-flex items-center gap-1 text-success"><Check className="h-3 w-3" /> Saved</span>
    : saved[id] === 'error' ? <span className="text-destructive">Not saved</span> : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl lg:text-4xl">Class log</h1>
        <p className="mt-1 text-sm text-muted-foreground">Type the weight each athlete used. It saves when you move to the next athlete. Gray numbers are their targets.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Program" value={templateId} onChange={(e) => { const p = new URLSearchParams(); if (e.target.value) p.set('program', e.target.value); setParams(p, { replace: true }); }} className="h-9 rounded-full border border-input bg-background px-3 text-sm">
          <option value="">Pick a program</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {tpl && tpl.days.map((d) => <button key={d.key} onClick={() => set('day', d.key)} className={cn('rounded-full px-3 py-1.5 text-sm font-medium', dayKey === d.key ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{d.label}</button>)}
        {tpl && (
          <select aria-label="Week" value={week || ''} onChange={(e) => set('week', e.target.value)} className="h-9 rounded-full border border-input bg-background px-3 text-sm">
            {Array.from({ length: tpl.weeks - firstWeek(tpl) + 1 }, (_, i) => firstWeek(tpl) + i).map((w) => <option key={w} value={w}>Week {w}</option>)}
          </select>
        )}
      </div>
      {rows === undefined && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      {rows && !rows.length && <p className="py-12 text-center text-sm text-muted-foreground">Nobody is on this program yet. <Link to={`/admin/programs/${templateId}`} className="text-primary">Assign athletes</Link>.</p>}
      {rows && rows.length > 0 && (
        <div className="space-y-3 sm:hidden">
          {rows.map((r) => (
            <div key={r.workout.id} className="rounded-xl border border-border bg-card" onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) saveRow(r); }}>
              <div className="flex items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                <Link to={`/admin/athletes/${r.athlete.id}`} className="font-semibold hover:text-primary">{athleteName(r.athlete)}</Link>
                <span className="text-xs">{status(r.workout.id) || <span className="text-muted-foreground">{new Date(r.workout.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}</span>
              </div>
              <div className="divide-y divide-border">
                {r.workout.exercises.map((ex) => {
                  const k = `${r.workout.id}|${ex.name}`;
                  return (
                    <label key={ex.name} className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2">
                      <span className="min-w-0"><span className="block truncate text-sm font-medium">{ex.name}</span><span className="block truncate text-xs text-muted-foreground">{ex.target || (ex.prescription || '').replace(/^\w+\s*-\s*/, '')}</span></span>
                      <Input aria-label={`${athleteName(r.athlete)} ${ex.name}`} className="h-11 w-24 shrink-0 text-right" inputMode="decimal" placeholder={hint(ex, r.maxes)} value={vals[k] ?? ''} onChange={(ev) => setVals({ ...vals, [k]: ev.target.value })} />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card sm:block">
          <table className="text-sm">
            <thead><tr className="border-b border-border text-left text-xs">
              <th className="sticky left-0 z-10 min-w-[150px] bg-card px-3 py-2 font-medium text-muted-foreground">Athlete</th>
              {exercises.map((e) => <th key={e.name} className="min-w-[110px] px-2 py-2 align-bottom font-medium"><span className="block">{e.name}</span><span className="block font-normal text-muted-foreground">{e.target || e.prescription.replace(/^\w+\s*-\s*/, '')}</span></th>)}
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.workout.id} className="border-b border-border last:border-0" onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) saveRow(r); }}>
                  <td className="sticky left-0 z-10 bg-card px-3 py-1.5">
                    <Link to={`/admin/athletes/${r.athlete.id}`} className="font-medium hover:text-primary">{athleteName(r.athlete)}</Link>
                    <span className="block text-[11px]">{status(r.workout.id) || <span className="text-muted-foreground">{new Date(r.workout.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}</span>
                  </td>
                  {exercises.map((e) => {
                    const ex = r.workout.exercises.find((x) => x.name === e.name);
                    if (!ex) return <td key={e.name} className="bg-muted/40" />;
                    const k = `${r.workout.id}|${e.name}`;
                    return <td key={e.name} className="px-1 py-1"><Input aria-label={`${athleteName(r.athlete)} ${e.name}`} className="h-8 px-2" inputMode="decimal" placeholder={hint(ex, r.maxes)} value={vals[k] ?? ''} onChange={(ev) => setVals({ ...vals, [k]: ev.target.value })} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
