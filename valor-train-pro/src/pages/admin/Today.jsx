import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, CalendarDays, ChevronRight, Dumbbell, Loader2, MessageSquare, MessageSquareText, NotebookPen, Plus, Users } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { fmtTime } from '@/lib/slots';
import { athleteName, displayFirstName, smsHref, weekRange } from '@/lib/valor';
import { photoPosition } from '@/lib/photos';
import { askSms, askText, reqDay } from '@/lib/leads';
import { StatTile } from '@/components/vtp';
import { useUnreadCount } from '@/lib/messages';
import { parseClassDays, scheduleFrom, slotDays, todayKey } from '@/lib/classdays';

const TZ = 'America/Los_Angeles';
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const longDay = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(d);
const shortDay = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso));

/** Family replies nobody on staff has opened yet (shared inbox), one tap into Messages. */
function FamilyMessagesCard() {
  const unread = useUnreadCount();
  if (!unread) return null;
  return (
    <Link to="/admin/messages" className="flex items-center gap-3 rounded-xl border border-primary/60 bg-primary/5 p-4 transition hover:bg-primary/10">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><MessageSquare className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{unread === 1 ? 'New message from a family' : `${unread} new messages from families`}</span>
        <span className="block text-sm text-muted-foreground">Open Messages to read and reply.</span>
      </span>
      <span className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Read</span>
    </Link>
  );
}

function Section({ title, count, action, children }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl">{title}{count != null && <span className="ml-2 font-body text-base text-muted-foreground">{count}</span>}</h2>
        {action}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">{children}</div>
    </section>
  );
}
const Row = ({ to, children, right }) => {
  const inner = <div className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3">{children}<span className="flex shrink-0 items-center gap-2">{right}{to && <ChevronRight className="h-4 w-4 text-muted-foreground" />}</span></div>;
  return to ? <Link to={to} className="block transition hover:bg-muted/50">{inner}</Link> : inner;
};
const Empty = ({ children }) => <p className="px-4 py-5 text-sm text-muted-foreground">{children}</p>;

/** Who's coming, by class time, from each athlete's class days (families pick them in the app, staff can edit).
 *  Opens on today; the day chips show any weekday (QB school only runs Tue and Thu, 12/12/2026). */
function ComingToday() {
  const [rows, setRows] = useState(null);
  const [sched, setSched] = useState(null);
  const today = todayKey();
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    Promise.all([
      supabase.from('athletes').select('id, first_name, last_name, class_days').is('archived_at', null).eq('is_example', false).not('class_days', 'is', null),
      supabase.from('settings').select('value').eq('key', 'class_schedule').maybeSingle(),
    ]).then(([{ data: ks }, { data: st }]) => { setSched(scheduleFrom(st?.value)); setRows(ks || []); });
  }, []);
  if (!rows || !sched) return null;
  const day = picked || today;
  const isToday = day === today;
  const kids = rows.map((k) => ({ ...k, ...parseClassDays(k.class_days) })).filter((k) => k.days.includes(day));
  const running = sched.slots.filter((sl) => slotDays(sl, sched).includes(day));
  const slots = [...running, { key: '', time: 'No time picked', who: '' }];
  return (
    <Section title={isToday ? 'Coming today' : `Coming ${day}`} count={kids.length || null}
      action={<div className="flex flex-wrap gap-1" role="group" aria-label="Day">{sched.days.map((d) => (
        <button key={d} type="button" aria-pressed={d === day} onClick={() => setPicked(d)}
          className={d === day ? 'rounded-full bg-foreground px-2.5 py-1 text-xs font-semibold text-background' : 'rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground'}>{d}</button>
      ))}</div>}>
      {!kids.length && <Empty>{day === 'Sat' || day === 'Sun' ? 'No classes on the weekend.' : `Nobody has picked ${isToday ? 'today' : day} yet. Families pick their days in the app, or set them on the athlete page.`}</Empty>}
      {slots.map((sl) => {
        const here = kids.filter((k) => (sl.key ? k.slot === sl.key : !running.some((x) => x.key === k.slot)));
        if (!here.length) return null;
        return (
          <div key={sl.key || 'none'} className="px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{sl.time}{sl.who ? ` · ${sl.who}` : ''} · {here.length}</p>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">{here.map((k) => <Link key={k.id} to={`/admin/athletes/${k.id}`} className="font-medium hover:underline">{athleteName(k)}</Link>)}</p>
          </div>
        );
      })}
    </Section>
  );
}

/** Staff home: what needs doing today, in the order it happens at the gym. */
export default function Today() {
  const { user } = useAuth();
  const [d, setD] = useState(null);

  useEffect(() => {
    (async () => {
      const now = new Date();
      const today = ymd(now);
      const weekAhead = new Date(now.getTime() + 8 * 86400000).toISOString();
      const { start: weekStart, end: weekEnd } = weekRange(now);
      const [{ data: todayWs }, { data: nextWs }, { data: books }, { data: reqs }, { data: roster }, { count: enrolledCount }, { count: waitingCount }, { count: assessWeekCount }, { count: visitsWeekCount }] = await Promise.all([
        supabase.from('workouts').select('id, template_id, day_key, week, title, program, athlete_id').eq('date', today).not('template_id', 'is', null),
        supabase.from('workouts').select('date').not('template_id', 'is', null).gt('date', today).order('date').limit(1),
        supabase.from('bookings').select('*').in('status', ['booked', 'attended', 'no_show']).gte('slot_start', new Date(now.getTime() - 12 * 3600000).toISOString()).lte('slot_start', weekAhead).order('slot_start'),
        supabase.from('bookings').select('*').eq('status', 'requested').order('inquired_at', { ascending: false }),
        supabase.from('athletes_admin').select('id, first_name, last_name, parent_name, parent_phone, stage, archived_at').eq('stage', 'assessed'),
        supabase.from('athletes_admin').select('id', { count: 'exact', head: true }).eq('stage', 'enrolled'),
        supabase.from('athletes_admin').select('id', { count: 'exact', head: true }).eq('stage', 'lead'),
        supabase.from('bookings').select('id', { count: 'exact', head: true }).neq('status', 'canceled').gte('slot_start', `${weekStart}T00:00:00`).lte('slot_start', `${weekEnd}T23:59:59`),
        supabase.from('class_visits').select('id', { count: 'exact', head: true }).gte('visited_at', `${weekStart}T00:00:00`).lte('visited_at', `${weekEnd}T23:59:59`),
      ]);
      const ids = (todayWs || []).map((w) => w.id);
      const { data: logs } = ids.length ? await supabase.from('workout_logs').select('workout_id').in('workout_id', ids) : { data: [] };
      const logged = new Set((logs || []).map((l) => l.workout_id));
      const classes = {};
      (todayWs || []).forEach((w) => {
        const k = `${w.template_id}|${w.day_key}|${w.week}`;
        (classes[k] = classes[k] || { template_id: w.template_id, day_key: w.day_key, week: w.week, program: w.program, title: w.title, n: 0, logged: 0 });
        classes[k].n += 1; if (logged.has(w.id)) classes[k].logged += 1;
      });
      const firstDay = books?.length ? ymd(new Date(books[0].slot_start)) : null;
      setD({
        today, label: longDay(now), classes: Object.values(classes), nextClass: nextWs?.[0]?.date || null,
        assessDay: firstDay, assessments: (books || []).filter((b) => ymd(new Date(b.slot_start)) === firstDay),
        requests: (reqs || []).filter((b) => !b.contacted_at), textedCount: (reqs || []).filter((b) => b.contacted_at).length, followUps: roster || [],
        enrolledCount: enrolledCount || 0, waitingCount: waitingCount || 0, assessWeekCount: assessWeekCount || 0, visitsWeekCount: visitsWeekCount || 0,
      });
    })();
  }, []);

  if (!d) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const first = displayFirstName((user?.full_name || '').split(' ')[0]);
  const assessIsToday = d.assessDay === d.today;

  return (
    <div className="max-w-3xl space-y-8">
      <div className="relative overflow-hidden rounded-xl border border-border">
        <img src="/images/photos/staff-hero-coaches.webp" alt="" width={1200} height={500} style={{ objectPosition: photoPosition('/images/photos/staff-hero-coaches.webp') }} className="h-40 w-full object-cover sm:h-48" />
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/70 to-black/10" />
        <div className="relative -mt-10 flex flex-wrap items-end justify-between gap-3 bg-card px-5 pb-5 pt-2">
          <div>
            <p className="text-sm text-muted-foreground">{d.label}{first ? ` · Hey ${first}` : ''}</p>
            <h1 className="font-display text-4xl">Today</h1>
            <p className="mt-1 text-sm text-muted-foreground">Everything that needs your attention today, in the order it happens at the gym.</p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" className="gap-2"><Link to="/admin/log"><NotebookPen className="h-4 w-4" /> Class log</Link></Button>
            <Button asChild size="sm" className="gap-2"><Link to="/admin/bookings?walkin=1"><Plus className="h-4 w-4" /> Walk-in</Link></Button>
          </div>
        </div>
      </div>

      <FamilyMessagesCard />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile to="/admin/athletes?stage=enrolled" icon={Users} label="Enrolled" value={d.enrolledCount} />
        <StatTile to="/admin/athletes?stage=lead" icon={MessageSquareText} label="Waiting on a text" value={d.waitingCount} />
        <StatTile to="/admin/bookings" icon={CalendarCheck} label="Assessments this wk" value={d.assessWeekCount} />
        <StatTile to="/admin/log" icon={Dumbbell} label="Classes today" value={d.classes.length} />
        <StatTile to="/admin/log" icon={CalendarDays} label="Class visits this wk" value={d.visitsWeekCount} />
      </div>

      <ComingToday />

      <Section title="Classes today" count={d.classes.length || null}>
        {d.classes.length ? d.classes.map((c) => (
          <Row key={`${c.template_id}${c.day_key}${c.week}`} to={`/admin/log?program=${c.template_id}&day=${c.day_key}&week=${c.week}`}
            right={<span className={c.logged === c.n ? 'text-sm font-medium text-success' : 'text-sm text-muted-foreground'}>{c.logged}/{c.n} logged</span>}>
            <div className="min-w-0"><p className="truncate font-medium">{c.title} · week {c.week}</p><p className="truncate text-xs text-muted-foreground">{c.program} · {c.n} athlete{c.n === 1 ? '' : 's'}</p></div>
          </Row>
        )) : <Empty>No program classes today.{d.nextClass ? ` Next one is ${shortDay(d.nextClass + 'T12:00:00')}.` : ' Assign a program to athletes to see classes here.'}</Empty>}
      </Section>

      <Section title={assessIsToday ? 'Assessments today' : d.assessDay ? `Assessments ${shortDay(d.assessments[0].slot_start)}` : 'Assessments'} count={d.assessments.length || null}
        action={<Link to="/admin/bookings" className="text-sm text-primary hover:underline">All bookings</Link>}>
        {d.assessments.length ? d.assessments.map((b) => (
          <Row key={b.id} to={b.athlete_id ? `/admin/athletes/${b.athlete_id}` : '/admin/bookings'}
            right={<span className={b.status === 'attended' ? 'text-xs font-medium text-success' : b.status === 'no_show' ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}>{b.status === 'attended' ? 'Checked in' : b.status === 'no_show' ? 'No-show' : 'Booked'}</span>}>
            <div className="flex min-w-0 items-baseline gap-3"><span className="w-[4.75rem] shrink-0 whitespace-nowrap font-display text-lg">{fmtTime(new Date(b.slot_start))}</span><span className="truncate"><span className="font-medium">{b.athlete_first_name} {b.athlete_last_name || ''}</span><span className="text-xs text-muted-foreground"> · {[b.athlete_age && `age ${b.athlete_age}`, b.sport].filter(Boolean).join(' · ')}</span></span></div>
          </Row>
        )) : <Empty>No assessments booked this week.</Empty>}
      </Section>

      {d.requests.length > 0 && (
        <Section title="Waiting on a text" count={d.requests.length}>
          {d.requests.map((b) => (
            <Row key={b.id} right={b.parent_phone && <Button asChild size="sm" variant="outline" className="gap-1"><a href={smsHref(b.parent_phone, askSms(b))} onClick={() => supabase.from('bookings').update({ contacted_at: new Date().toISOString() }).eq('id', b.id).then(() => setD((x) => ({ ...x, requests: x.requests.filter((y) => y.id !== b.id), textedCount: (x.textedCount || 0) + 1 })))}><MessageSquare className="h-4 w-4" /> Text</a></Button>}>
              <div className="min-w-0"><p className="truncate font-medium">{b.athlete_first_name} {b.athlete_last_name || ''} <span className="font-normal text-muted-foreground">· {b.parent_name}</span></p><p className="truncate text-xs text-muted-foreground">{askText(b)}</p></div>
            </Row>
          ))}
        </Section>
      )}

      {d.textedCount > 0 && (
        <p className="text-sm text-muted-foreground">{d.textedCount} reached out, waiting to hear back. <Link to="/admin/bookings" className="font-medium text-primary hover:underline">See them in Assessments</Link></p>
      )}

      {d.followUps.length > 0 && (
        <Section title="Assessed, not enrolled" count={d.followUps.length}>
          {d.followUps.map((a) => (
            <Row key={a.id} right={a.parent_phone && <Button asChild size="sm" variant="outline" className="gap-1"><a href={smsHref(a.parent_phone, `Hi ${(a.parent_name || '').split(' ')[0]}, it's Valor. Any questions about getting ${a.first_name} started?`)}><MessageSquare className="h-4 w-4" /> Text</a></Button>}>
              <Link to={`/admin/athletes/${a.id}`} className="min-w-0 hover:text-primary"><p className="truncate font-medium">{athleteName(a)}</p><p className="truncate text-xs text-muted-foreground">{a.parent_name}</p></Link>
            </Row>
          ))}
        </Section>
      )}
    </div>
  );
}
