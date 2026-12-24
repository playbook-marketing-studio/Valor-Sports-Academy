import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { loadSettings, DEFAULT_METRICS, countsAsEnrollment, classesLeft, enrolledIds, itemName, weekRange, metricDelta } from '@/lib/valor';
import { supabase } from '@/api/supabaseClient';
import EnrollButton from '@/components/EnrollButton';
import { currentSub, isMonthlyItem, suggestedPlanKey, firstMonthNote, monthlyFor } from '@/lib/autopay';
import GetStarted, { WhoIsTraining } from '@/components/GetStarted';
import { SITE_ASSESSMENT_URL } from '@/lib/valor';
import AthleteForm from '@/components/AthleteForm';
import { AlertTriangle, Pencil } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useViewAs } from '@/lib/ViewAsContext';
import { EmptyState, ProgressRing, ProgressBar, StatTile, Chip } from '@/components/vtp';
import { photoPosition } from '@/lib/photos';
import { useUnreadCount } from '@/lib/messages';
import { MessageCircle } from 'lucide-react';
import { todayPT } from '@/lib/dates';
import { useQueryClient } from '@tanstack/react-query';
import { WaiverBanner } from '@/components/RequireWaiver';
import { Gift, Plus, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { giftItem, oneTimeItems, pendingCode, promoLine } from '@/lib/gifts';
import ClinicBanner from '@/components/ClinicBanner';
import { money } from '@/lib/autopay';
import { VALOR_EMAIL } from '@/lib/valor';
import { callFn } from '@/api/supabaseClient';
import { toast } from '@/components/ui/use-toast';
import { describeClassDays, fitsPlan } from '@/lib/classdays';
import ClassDaysPicker, { initialPick, pickReady, saveClassDays } from '@/components/ClassDaysPicker';

export default function Home() {
  const viewAs = useViewAs();
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [athletes, setAthletes] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [subs, setSubs] = useState([]);
  const [weekWorkouts, setWeekWorkouts] = useState([]);
  const [weekLoggedIds, setWeekLoggedIds] = useState(new Set());
  const [settings, setSettings] = useState({ enrollment: null, metrics: DEFAULT_METRICS });
  const enrolledPays = payments.filter(countsAsEnrollment);
  const [inClass, setInClass] = useState(new Set()); // enrolled via a program, even without a pack in the app
  useEffect(() => { enrolledIds(athletes.map((a) => a.id)).then(setInClass); }, [athletes]);
  const [editing, setEditing] = useState(null);
  const [addingKid, setAddingKid] = useState(false); // a parent adding a brother or sister (Corey 12/23/2026)
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);

  /** This week's (Mon-Sun) scheduled workouts + which ones are logged, for one or more athlete ids. */
  const loadWeek = async (ids) => {
    if (!ids?.length) { setWeekWorkouts([]); setWeekLoggedIds(new Set()); return; }
    const { start, end } = weekRange();
    const { data: ws } = await supabase.from('workouts').select('id, athlete_id, date').in('athlete_id', ids).gte('date', start).lte('date', end);
    setWeekWorkouts(ws || []);
    const wIds = (ws || []).map((w) => w.id);
    if (!wIds.length) { setWeekLoggedIds(new Set()); return; }
    const { data: logs } = await supabase.from('workout_logs').select('workout_id').in('workout_id', wIds);
    setWeekLoggedIds(new Set((logs || []).map((l) => l.workout_id)));
  };

  useEffect(() => {
    (async () => {
      try {
        const today = todayPT();

        // View-as: an admin looking at this one athlete's Home exactly as their
        // login would. RLS lets an admin see every row, so scope explicitly to
        // just this athlete id — no siblings, no "all" option.
        if (viewAs.isActive) {
          if (!viewAs.athlete) return;
          const a = viewAs.athlete;
          setUser({ full_name: a.first_name, role: 'parent' });
          setAthletes([a]);
          const [{ data: next }, { data: as }, { data: ps }, st, { data: sb }] = await Promise.all([
            supabase.from('workouts').select('id, athlete_id, title, date, day, week, program').gte('date', today).eq('athlete_id', a.id).order('date').limit(40),
            supabase.from('assessments').select('*').eq('athlete_id', a.id).order('date', { ascending: false }),
            supabase.from('payments').select('*').eq('athlete_id', a.id).eq('status', 'paid').order('paid_at', { ascending: false }),
            loadSettings(),
            supabase.from('subscriptions').select('*').eq('athlete_id', a.id).in('status', ['active', 'past_due']),
          ]);
          setUpcoming(next || []);
          setAssessments(as || []); setPayments(ps || []); setSettings(st); setSubs(sb || []);
          loadWeek([a.id]);
          return;
        }

        const me = await base44.auth.me();
        setUser(me);

        const [kids, { data: next }] = await Promise.all([
          me.role === 'admin' ? [] : base44.entities.Athlete.list('first_name', 20).then((ks) => ks.filter((k) => !k.archived_at)).catch(() => []),
          supabase.from('workouts').select('id, athlete_id, title, date, day, week, program').gte('date', today).not('athlete_id', 'is', null).order('date').limit(40),
        ]);
        setUpcoming(next || []);
        setAthletes(kids);
        if (me.role !== 'admin' && kids.length) {
          const ids = kids.map((k) => k.id);
          const [{ data: as }, { data: ps }, st, { data: sb }] = await Promise.all([
            supabase.from('assessments').select('*').in('athlete_id', ids).order('date', { ascending: false }),
            supabase.from('payments').select('*').in('athlete_id', ids).eq('status', 'paid').order('paid_at', { ascending: false }),
            loadSettings(),
            supabase.from('subscriptions').select('*').in('athlete_id', ids).in('status', ['active', 'past_due']),
          ]);
          setAssessments(as || []); setPayments(ps || []); setSettings(st); setSubs(sb || []);
          loadWeek(ids);
        } else if (me.role !== 'admin') {
          setSettings(await loadSettings());
        }

      } catch (e) {
        // ignore
      } finally {
        setLoading(false);
      }
    })();
  }, [reload, viewAs.isActive, viewAs.athlete]);

  const firstName = user?.full_name?.split(' ')[0] || 'Athlete';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const hasMonthly = (settings?.enrollment?.items || []).some(isMonthlyItem);
  // kids with no autopay and no active paid pack: the rollout email sends their parents here to start autopay
  const needsPlan = athletes.filter((a) => !currentSub(subs.filter((x) => x.athlete_id === a.id)) && !enrolledPays.some((x) => x.athlete_id === a.id));
  const showPlanCard = !viewAs.isActive && hasMonthly && needsPlan.length > 0;
  // 12/14/2026 (Omar: two places to pay for one kid was confusing): a kid listed in "Set up your monthly plan" gets
  // no second picker on their own card, just a pointer up to it.
  const pickAbove = (a) => showPlanCard && needsPlan.some((x) => x.id === a.id);
  // a parent login with room for another kid (fn family caps a login at 4); an athlete's own login adds nobody
  const canAddKid = !viewAs.isActive && !loading && user?.role !== 'admin' && athletes.length > 0 && athletes.length < 4 && !athletes.some((a) => a.user_id && a.user_id === user?.id);
  const toPlanCard = () => document.getElementById('pick-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });


  return (
    <div className="space-y-8">
      <div className="relative overflow-hidden rounded-xl border border-border">
        <img src="/images/photos/facility-weights.webp" alt="" width={1200} height={500} style={{ objectPosition: photoPosition('/images/photos/facility-weights.webp') }} className="h-36 w-full object-cover sm:h-44" />
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/70 to-black/10" />
        <div className="relative -mt-8 bg-card px-5 pb-5 pt-2">
          <h1 className="font-display text-4xl">{greeting}, {firstName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your athlete's results, this week's workouts, meals and progress, all here.</p>
        </div>
      </div>

      {!viewAs.isActive && <NewMessagesCard />}
      {!viewAs.isActive && <WaiverBanner />}

      {/* the O-line clinic for families already in the app (Omar 12/21/2026); takes itself down when sign-ups close */}
      {!viewAs.isActive && user?.role !== 'admin' && <ClinicBanner />}

      {/* a gift code they opened before signing in (GiftRedeem remembers it) */}
      {!viewAs.isActive && user?.role !== 'admin' && pendingCode() && (
        <Link to={`/gift/${pendingCode()}`} className="flex items-center gap-3 rounded-xl border border-primary/60 bg-primary/5 p-4 transition hover:bg-primary/10">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Gift className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold">You have a gift to claim</span><span className="block text-sm text-muted-foreground">Add the classes to your athlete.</span></span>
          <span className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Claim</span>
        </Link>
      )}

      {!viewAs.isActive && user?.role !== 'admin' && !loading && <GiftCard cfg={settings.enrollment} />}

      {/* The move off UpperHand (10/21/2026): the login email says "tap Start autopay", so it's the first thing they see */}
      {showPlanCard && (
        <div id="pick-plan" className="scroll-mt-24 space-y-3 rounded-xl border border-primary/60 bg-primary/5 p-4">
          <div>
            <h2 className="font-display text-2xl">Set up your monthly plan</h2>
            <p className="mt-1 text-sm text-muted-foreground">{needsPlan.every((a) => a.app_signup_at) ? `Pick a plan so ${needsPlan.map((a) => a.first_name).join(' and ')} can start training.` : `One step left: start autopay so ${needsPlan.map((a) => a.first_name).join(' and ')} keep${needsPlan.length === 1 ? 's' : ''} training.`} {firstMonthNote(needsPlan.every((a) => a.app_signup_at) ? monthlyFor(needsPlan[0], settings.enrollment?.monthly) : settings.enrollment?.monthly)}</p>
            {promoLine(settings.enrollment) && <p className="mt-2 text-sm font-semibold text-primary">{promoLine(settings.enrollment)}</p>}
            {/* signed up in the app, no assessment yet: buying first is fine, the free assessment is still there (Omar 11/9) */}
            {needsPlan.some((a) => a.app_signup_at && !assessments.some((x) => x.athlete_id === a.id)) && (
              <p className="mt-1 text-sm text-muted-foreground">Haven't done your free assessment? <a href={SITE_ASSESSMENT_URL} className="font-medium text-primary hover:underline">Book it here</a>. The coach can switch your plan after.</p>
            )}
          </div>
          {needsPlan.map((a) => (
            <div key={a.id} className="space-y-1">
              {needsPlan.length > 1 && <p className="text-sm font-semibold">{a.first_name}</p>}
              <EnrollButton athlete={a} cfg={settings.enrollment} recommendedKey={assessments.find((x) => x.athlete_id === a.id)?.recommended_plan || suggestedPlanKey(a, settings.enrollment)} coachPick={assessments.find((x) => x.athlete_id === a.id)?.recommended_plan} />
            </div>
          ))}
        </div>
      )}

      {/* Next up: each enrolled kid's next workout, one tap to start */}
      {athletes.some((a) => upcoming.some((w) => w.athlete_id === a.id)) && (
        <div className="space-y-2">
          <h2 className="font-display text-2xl">Next up</h2>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {athletes.map((a) => {
              const w = upcoming.find((x) => x.athlete_id === a.id);
              if (!w) return null;
              const isToday = w.date === todayPT();
              return (
                <Link key={a.id} to={`${viewAs.basePath}/workout/${w.id}`} className="flex min-h-[64px] items-center justify-between gap-3 px-4 py-3 transition hover:bg-muted/50">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{athletes.length > 1 ? `${a.first_name}: ` : ''}{w.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{isToday ? 'Today' : new Date(w.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}{w.week ? ` · week ${w.week}` : ''}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">{isToday ? 'Start' : 'View'}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Athletes: assessment results + program (parents) */}
      {athletes.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {athletes.map((a) => {
            const athleteAssessments = assessments.filter((x) => x.athlete_id === a.id); // newest first
            const as = athleteAssessments[0];
            const prevAs = athleteAssessments[1];
            const paid = enrolledPays.find((x) => x.athlete_id === a.id);
            const enrolledNoPack = !paid && inClass.has(a.id);
            const lapsed = !paid && !enrolledNoPack && payments.some((x) => x.athlete_id === a.id);
            const autopay = currentSub(subs.filter((x) => x.athlete_id === a.id));
            const left = enrolledPays.filter((x) => x.athlete_id === a.id).reduce((n, x) => (n == null || classesLeft(x) == null ? null : n + classesLeft(x)), 0);
            const packTotal = enrolledPays.filter((x) => x.athlete_id === a.id).reduce((n, x) => n + (x.classes_total || 0), 0);
            const cls = itemName(settings.enrollment, as?.recommended_plan);
            const filled = as ? settings.metrics.filter((m) => as.metrics?.[m.key]) : [];
            const athleteWeek = weekWorkouts.filter((w) => w.athlete_id === a.id);
            const weekDone = athleteWeek.filter((w) => weekLoggedIds.has(w.id)).length;
            return (
              <Card key={a.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between">
                    <CardTitle className="font-display text-2xl">{a.first_name} {a.last_name || ''}</CardTitle>
                    {!viewAs.isActive && (
                      <button onClick={() => setEditing(a)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Pencil className="h-3 w-3" /> Edit</button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{[a.age && `Age ${a.age}`, a.sport].filter(Boolean).join(' · ')}</p>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {(paid || enrolledNoPack) && (
                    <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border px-3 py-3">
                      {paid && left != null ? (
                        <ProgressRing value={packTotal > 0 ? (left / packTotal) * 100 : 0} size={76} strokeWidth={8} label={String(left)} sublabel="classes left" />
                      ) : paid ? (
                        <ProgressRing value={100} size={76} strokeWidth={8} label={'∞'} sublabel="classes left" />
                      ) : (
                        <Chip active>In a class</Chip>
                      )}
                      <div className="min-w-[140px] flex-1">
                        {athleteWeek.length > 0 ? (
                          <ProgressBar value={weekDone} max={athleteWeek.length} label="This week" sublabel={`${weekDone}/${athleteWeek.length} workouts`} />
                        ) : (
                          <p className="text-xs text-muted-foreground">No workouts scheduled this week.</p>
                        )}
                      </div>
                    </div>
                  )}
                  {!as && <p className="text-muted-foreground">Assessment results show up here after the session.</p>}
                  {as && (
                    <>
                      <p className="text-xs text-muted-foreground">Assessment results · {new Date(as.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                      {filled.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {filled.map((m) => {
                            const delta = prevAs?.metrics?.[m.key] != null ? metricDelta(as.metrics[m.key], prevAs.metrics[m.key], m.unit) : null;
                            return (
                              <StatTile
                                key={m.key}
                                label={m.label}
                                value={as.metrics[m.key]}
                                unit={m.unit}
                                trend={delta ? { label: `${delta.label} vs last`, direction: delta.direction, tone: delta.tone } : undefined}
                              />
                            );
                          })}
                        </div>
                      )}
                      {as.work_on && <p><span className="font-semibold">Work on first:</span> {as.work_on}</p>}
                      {as.notes && <p className="text-muted-foreground">{as.notes}</p>}
                    </>
                  )}
                  {cls && <p><span className="font-semibold">Coach recommends:</span> {cls}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                    {enrolledNoPack ? <p><span className="font-semibold text-success">Enrolled.</span> {a.first_name} is in a class at Valor. Workouts, nutrition and their training plan are unlocked.</p>
                      : paid ? <p><span className="font-semibold text-success">Enrolled.</span> {left == null ? 'Unlimited classes' : `${left} class${left === 1 ? '' : 'es'} left`}{paid.covers_until ? `, good through ${new Date(paid.covers_until).toLocaleDateString()}` : ''}. Workouts, nutrition and their training plan are unlocked.</p>
                      : pickAbove(a) ? <p>{lapsed ? `${a.first_name}'s classes are used up or expired.` : `${a.first_name} isn't enrolled yet.`} <button type="button" onClick={toPlanCard} className="font-semibold text-primary hover:underline">Pick a plan above</button> to unlock workouts, nutrition and their training plan.</p>
                      : <p>{lapsed ? `${a.first_name}'s classes are used up or expired. Buy more` : `Enroll ${a.first_name}`} to unlock workouts, nutrition and their training plan.</p>}
                    {!paid && (!enrolledNoPack || hasMonthly) && !autopay && !viewAs.isActive && !pickAbove(a) && <EnrollButton compact athlete={a} cfg={settings.enrollment} recommendedKey={as?.recommended_plan || suggestedPlanKey(a, settings.enrollment)} label={lapsed ? 'Buy more classes' : undefined} />}
                  </div>
                  {/* already on a plan or a pack: add one-time classes on top (Black Friday 2026, Omar 11/27); autopay is untouched */}
                  {(paid || autopay || (enrolledNoPack && !hasMonthly)) && !viewAs.isActive && <AddClasses athlete={a} cfg={settings.enrollment} />}
                  {/* which days they come (Corey 11/24): families pick, coaches see it on Today and the athlete page */}
                  {(paid || autopay || enrolledNoPack) && (
                    <ClassDays athlete={a} schedule={settings.classSchedule} readOnly={viewAs.isActive}
                      plan={(settings.enrollment?.items || []).find((i) => i.key === autopay?.plan_key) || null}
                      onSaved={(v) => setAthletes((ks) => ks.map((k) => (k.id === a.id ? { ...k, class_days: v } : k)))} />
                  )}
                  {/* Payments sit on Home only until autopay is set up (Omar 11/11/2026). After that the plan, Update card and Cancel live under Account; Home only speaks up when a charge fails. */}
                  {autopay?.status === 'past_due' && (
                    <Link to={`${viewAs.basePath}/account`} className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>The last monthly payment didn't go through. <span className="font-semibold underline">Update the card in Account</span>.</span>
                    </Link>
                  )}
                  <Link to={`${viewAs.basePath}/account`} className="inline-block text-sm font-medium text-primary hover:underline">Account &amp; billing</Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {!viewAs.isActive && user?.role !== 'admin' && !loading && (
        <p className="text-center text-xs text-muted-foreground">Have a gift code? <Link to="/gift" className="font-medium text-primary hover:underline">Redeem it</Link> · Questions? Email <span className="font-medium text-foreground">{VALOR_EMAIL}</span></p>
      )}

      {/* A parent adds a brother or sister on their own (Corey 12/23/2026: "are they able to add siblings on their side or just admin?").
          Same fn family add_athlete as "Who's training?" (4 athletes a login, coaches get the sign-up alert). Not for an athlete's own login. */}
      {canAddKid && (addingKid ? (
        <div id="add-athlete" className="scroll-mt-24">
          <WhoIsTraining fixedRole="parent" onCancel={() => setAddingKid(false)}
            copy={{ title: 'Add another athlete', blurb: 'Add a brother or sister to this login. Each athlete gets their own plan, and you pick it right after.', cta: 'Add athlete' }}
            onAdded={() => { setAddingKid(false); setReload((n) => n + 1); qc.invalidateQueries({ queryKey: ['waiver-mine'] }); toast({ title: 'Added', description: 'Now pick their plan at the top of this page.' }); document.getElementById('vtp-main')?.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </div>
      ) : (
        <Button variant="outline" className="w-full gap-2" onClick={() => setAddingKid(true)}><UserPlus className="h-4 w-4" /> Add another athlete</Button>
      ))}

      <AthleteForm open={!!editing} onOpenChange={(o) => !o && setEditing(null)} mode="parent_edit" athlete={editing} onSaved={() => setReload((n) => n + 1)} />

      {/* signed up in the app with no athlete yet (Valor 11/9/2026): connect the kid on file, or add who's training */}
      {athletes.length === 0 && !loading && !viewAs.isActive && user?.role !== 'admin' && <GetStarted promo={promoLine(settings.enrollment)} onAdded={() => { setReload((n) => n + 1); qc.invalidateQueries({ queryKey: ['waiver-mine'] }); }} />}
      {athletes.length === 0 && !loading && viewAs.isActive && (
        <EmptyState
          photo="/images/photos/facility-wide.webp"
          title="Nothing here yet"
          message="Your athlete shows up here after their free assessment. Questions? Call or text 509-987-4612."
          actionLabel="Text us"
          href="sms:5099874612"
        />
      )}
    </div>
  );
}

/** "Give 3 classes as a gift": shown while a settings item is giftable (the Black Friday pass). */
function GiftCard({ cfg }) {
  const item = giftItem(cfg);
  if (!item) return null;
  return (
    <Link to="/gift/buy" className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 transition hover:border-primary/50">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Gift className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Give {item.classes ? `${item.classes} classes` : 'classes'} as a gift</span>
        <span className="block text-sm text-muted-foreground">{promoLine(cfg) || `${item.name} · ${money(item.amount_cents)}`} Get a voucher to save, text or email.</span>
      </span>
      <span className="shrink-0 rounded-full border border-primary px-4 py-2 text-sm font-bold text-primary">Give</span>
    </Link>
  );
}

/** "Which days is X coming?": the plan's class times + that many days. Shown under each enrolled kid. */
function ClassDays({ athlete, schedule, plan, readOnly, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState(() => initialPick(athlete.class_days, schedule, plan));
  const [busy, setBusy] = useState(false);
  const has = !!athlete.class_days;
  const fits = has && fitsPlan(athlete.class_days, schedule, plan);
  if (readOnly) return has ? <p className="text-sm"><span className="font-semibold">Class days:</span> {describeClassDays(athlete.class_days, schedule)}</p> : null;
  if (fits && !editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p><span className="font-semibold">Class days:</span> {describeClassDays(athlete.class_days, schedule)}</p>
        <button type="button" onClick={() => { setPick(initialPick(athlete.class_days, schedule, plan)); setEditing(true); }} className="text-xs font-medium text-primary hover:underline">Change days</button>
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    try {
      const v = await saveClassDays(athlete.id, pick, plan?.key);
      onSaved?.(v); setEditing(false);
      toast({ title: 'Saved', description: `The coaches will see ${athlete.first_name} on ${describeClassDays(v, schedule)}.` });
    } catch (e) {
      toast({ title: 'Could not save the days', description: e.message });
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 rounded-lg border border-primary/50 bg-primary/5 p-3">
      <div>
        <p className="text-sm font-semibold">Which days is {athlete.first_name} coming?</p>
        <p className="text-xs text-muted-foreground">{has && !fits ? `${athlete.first_name}'s days don't match the plan (${describeClassDays(athlete.class_days, schedule)}). ` : ''}Pick a class time and days so the coaches know who's coming. You can change it any time.</p>
      </div>
      <ClassDaysPicker schedule={schedule} plan={plan} value={pick} onChange={setPick} name={athlete.first_name} />
      <div className="flex gap-2">
        <Button size="sm" disabled={!pickReady(pick, plan) || busy} onClick={save}>{busy ? 'Saving…' : 'Save days'}</Button>
        {fits && <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
    </div>
  );
}

/** A kid already on autopay or a pack: buy a one-time class pack on top. The plan and its card stay as they are. */
function AddClasses({ athlete, cfg }) {
  const [open, setOpen] = useState(false);
  const items = oneTimeItems(cfg);
  if (!items.length) return null;
  if (!open) {
    return (
      <Button size="sm" variant="outline" className="gap-1" onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /> Add classes</Button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-semibold">Add classes for {athlete.first_name}</p>
      <p className="text-xs text-muted-foreground">One-time, on top of {athlete.first_name}'s plan. The monthly plan and autopay stay the same, and the monthly classes get used first.</p>
      <EnrollButton athlete={athlete} cfg={{ ...cfg, items }} recommendedKey={giftItem(cfg)?.key || items[0].key} />
    </div>
  );
}

/** On login: the newest unread note from Valor, one tap into Messages. */
function NewMessagesCard() {
  const unread = useUnreadCount();
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    if (!unread) { setLatest(null); return; }
    supabase.from('messages').select('kind, title, body, created_at').eq('from_staff', true).order('created_at', { ascending: false }).limit(1).maybeSingle().then(({ data }) => setLatest(data));
  }, [unread]);
  if (!unread || !latest) return null;
  return (
    <Link to="/messages" className="flex items-start gap-3 rounded-xl border border-primary/60 bg-primary/5 p-4 transition hover:bg-primary/10">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><MessageCircle className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{unread === 1 ? 'New message from Valor' : `${unread} new messages from Valor`}</span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{latest.kind === 'announcement' && latest.title ? `${latest.title}: ` : ''}{latest.body}</span>
      </span>
      <span className="shrink-0 self-center rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Read</span>
    </Link>
  );
}
