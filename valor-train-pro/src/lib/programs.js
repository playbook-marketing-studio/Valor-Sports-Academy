// Program templates (Corey's workbook, imported) → per-athlete workouts.
import { supabase } from '@/api/supabaseClient';

import { buildWorkouts } from './programs-core.js';
import { todayPT } from './dates';
import { countsAsEnrollment } from './valor';
export { firstWeek, shiftDays, weekdayName, nextMonday, mondayOf, parsePrescription, parseTarget, exercisesFor, buildWorkouts } from './programs-core.js';

/** Put athletes on a program. Returns { assigned, skipped } (skipped = already on it). */
export async function assignProgram(template, athleteIds, startMonday, weekdayOverrides = {}) {
  const { data: existing } = await supabase.from('program_assignments').select('athlete_id').eq('template_id', template.id).in('athlete_id', athleteIds);
  const already = new Set((existing || []).map((r) => r.athlete_id));
  let assigned = 0;
  for (const aid of athleteIds) {
    if (already.has(aid)) continue;
    const { data: asg, error } = await supabase.from('program_assignments')
      .insert({ template_id: template.id, athlete_id: aid, start_date: startMonday, day_weekdays: weekdayOverrides }).select('id').single();
    if (error) throw error;
    const { error: e2 } = await supabase.from('workouts').insert(buildWorkouts(template, aid, asg.id, startMonday, weekdayOverrides));
    if (e2) { await supabase.from('program_assignments').delete().eq('id', asg.id); throw e2; }
    assigned++;
  }
  return { assigned, skipped: already.size };
}

/** Take one athlete off a program. Their workouts from it go with it (same as Remove on the athlete's Training tab). */
export async function removeAssignment(assignmentId) {
  const { error } = await supabase.from('program_assignments').delete().eq('id', assignmentId);
  if (error) throw error;
}

/**
 * Everyone a coach could put on a program (12/14/2026, "make it easy for them to assign and remove"): each
 * athlete with their monthly plan (active or payment failed), whether anything paid is active, and the programs
 * they're on. A program on its own opens the app's workouts, so the picker shows who isn't paying.
 */
export async function assignRoster() {
  const [{ data: kids }, { data: subs }, { data: pays }, { data: asgs }] = await Promise.all([
    supabase.from('athletes').select('id, first_name, last_name, age, season, sport').is('archived_at', null).order('first_name'),
    supabase.from('subscriptions').select('athlete_id, plan_key, plan_name, status').in('status', ['active', 'past_due']),
    supabase.from('payments').select('athlete_id, status, covers_until, classes_total, classes_used').eq('status', 'paid'),
    supabase.from('program_assignments').select('id, athlete_id, template_id, template:program_templates(name)'),
  ]);
  const plan = new Map((subs || []).map((x) => [x.athlete_id, { key: x.plan_key, name: x.plan_name, failed: x.status === 'past_due' }]));
  const paid = new Set((pays || []).filter(countsAsEnrollment).map((x) => x.athlete_id));
  const progs = new Map();
  for (const a of asgs || []) {
    if (!progs.has(a.athlete_id)) progs.set(a.athlete_id, []);
    progs.get(a.athlete_id).push({ assignment_id: a.id, template_id: a.template_id, name: a.template?.name || 'Program' });
  }
  return (kids || []).map((k) => ({
    ...k, plan: plan.get(k.id) || null, paying: (plan.has(k.id) && !plan.get(k.id).failed) || paid.has(k.id), programs: progs.get(k.id) || [],
  }));
}

/**
 * Change one athlete's start week and/or which weekday each program day falls on
 * (0 = skip that day). Rebuilds every workout from that assignment that nobody has
 * logged; logged workouts stay exactly as they are.
 */
export async function rescheduleAssignment(assignment, template, startMonday, weekdayOverrides = {}) {
  const { error } = await supabase.from('program_assignments')
    .update({ start_date: startMonday, day_weekdays: weekdayOverrides }).eq('id', assignment.id);
  if (error) throw error;
  const { data: ws } = await supabase.from('workouts').select('id, week, day_key').eq('assignment_id', assignment.id);
  const ids = (ws || []).map((w) => w.id);
  const { data: logs } = ids.length ? await supabase.from('workout_logs').select('workout_id').in('workout_id', ids) : { data: [] };
  const logged = new Set((logs || []).map((l) => l.workout_id));
  const drop = (ws || []).filter((w) => !logged.has(w.id));
  if (drop.length) {
    const { error: e1 } = await supabase.from('workouts').delete().in('id', drop.map((w) => w.id));
    if (e1) throw e1;
  }
  const keep = new Set((ws || []).filter((w) => logged.has(w.id)).map((w) => `${w.week}|${w.day_key}`));
  const fresh = buildWorkouts(template, assignment.athlete_id, assignment.id, startMonday, weekdayOverrides)
    .filter((w) => !keep.has(`${w.week}|${w.day_key}`));
  if (fresh.length) {
    const { error: e2 } = await supabase.from('workouts').insert(fresh);
    if (e2) throw e2;
  }
  return { rebuilt: fresh.length, kept: keep.size };
}

/** The coach's own log for a workout (one per workout per coach), or null. */
export async function coachLogFor(workoutId, userId) {
  const { data } = await supabase.from('workout_logs').select('*').eq('workout_id', workoutId).eq('owner_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data;
}
/** Save "weight used" per exercise for a workout, as the signed-in coach. entries: { exerciseName: { weight, reps, notes } } */
export async function saveCoachLog(workout, userId, entries) {
  const logged = workout.exercises.map((e) => ({ name: e.name, sets: e.sets, reps: entries[e.name]?.reps ?? e.reps, weight: entries[e.name]?.weight ?? null, notes: entries[e.name]?.notes || '' }))
    .filter((e) => e.weight != null && e.weight !== '' || e.notes);
  const existing = await coachLogFor(workout.id, userId);
  const values = { owner_id: userId, athlete_id: workout.athlete_id, workout_id: workout.id, workout_title: workout.title, date: workout.date, week: workout.week, day: workout.day, logged_exercises: logged };
  const res = existing ? await supabase.from('workout_logs').update(values).eq('id', existing.id) : await supabase.from('workout_logs').insert(values);
  if (res.error) throw res.error;
  return logged.length;
}

/**
 * Push template changes to athletes already on it: replaces their UPCOMING workouts (today on)
 * that nobody has logged. Past and logged workouts stay as they are. Returns counts.
 */
export async function resyncAssignments(template) {
  const today = todayPT();
  const { data: asgs } = await supabase.from('program_assignments').select('*').eq('template_id', template.id);
  let replaced = 0, kept = 0;
  for (const a of asgs || []) {
    const { data: ws } = await supabase.from('workouts').select('id, week, day_key, date').eq('assignment_id', a.id);
    const ids = (ws || []).map((w) => w.id);
    const { data: logs } = ids.length ? await supabase.from('workout_logs').select('workout_id').in('workout_id', ids) : { data: [] };
    const logged = new Set((logs || []).map((l) => l.workout_id));
    const drop = (ws || []).filter((w) => w.date >= today && !logged.has(w.id));
    if (drop.length) {
      const { error } = await supabase.from('workouts').delete().in('id', drop.map((w) => w.id));
      if (error) throw error;
    }
    const keep = new Set((ws || []).filter((w) => !drop.includes(w)).map((w) => `${w.week}|${w.day_key}`));
    kept += keep.size;
    const fresh = buildWorkouts(template, a.athlete_id, a.id, a.start_date, a.day_weekdays || {})
      .filter((w) => w.date >= today && !keep.has(`${w.week}|${w.day_key}`));
    if (fresh.length) {
      const { error } = await supabase.from('workouts').insert(fresh);
      if (error) throw error;
    }
    replaced += fresh.length;
  }
  return { athletes: (asgs || []).length, replaced, kept };
}
