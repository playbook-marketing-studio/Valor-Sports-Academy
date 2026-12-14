import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { assignProgram, assignRoster, firstWeek, mondayOf, nextMonday, shiftDays, weekdayName } from '@/lib/programs';
import { athleteName } from '@/lib/valor';
import { cn } from '@/lib/utils';

/** Put one or more athletes on a program from a start Monday. Pass `template` to lock the program, or `initialTemplateId` to preselect it while still letting staff change it; pass `athleteIds` to preselect athletes. */
export default function AssignProgramDialog({ open, onOpenChange, template: fixedTemplate = null, athleteIds = [], initialTemplateId = '', onDone }) {
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [athletes, setAthletes] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [start, setStart] = useState(nextMonday());
  const [overrides, setOverrides] = useState({});
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) return;
    setPicked(new Set(athleteIds)); setStart(nextMonday()); setOverrides({}); setQ(''); setAthletes([]);
    setTemplateId(fixedTemplate?.id || initialTemplateId || '');
    supabase.from('program_templates').select('*').order('created_at').then(({ data }) => setTemplates(data || []));
    assignRoster().then(setAthletes).catch((e) => toast({ title: 'Could not load athletes', description: e.message }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const template = fixedTemplate || templates.find((t) => t.id === templateId);
  const first = firstWeek(template);
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // everyone (12/14: the season filter hid kids); type to search. Kids already on this program can't be picked twice.
  const onIt = (a) => !!template && a.programs.some((p) => p.template_id === template.id);
  const shown = athletes.filter((a) => !q.trim() || athleteName(a).toLowerCase().includes(q.trim().toLowerCase()));
  // one tap picks a group: everyone on a monthly plan, or everyone on another program (moving kids to the next block)
  const groups = [];
  const add = (key, label, a) => { let g = groups.find((x) => x.key === key); if (!g) groups.push(g = { key, label, ids: [] }); g.ids.push(a.id); };
  for (const a of athletes) {
    if (onIt(a)) continue;
    if (a.plan) add(`plan:${a.plan.key}`, a.plan.name, a);
    for (const p of a.programs) if (p.template_id !== template?.id) add(`prog:${p.template_id}`, `On ${p.name}`, a);
  }
  groups.sort((x, y) => (x.key < y.key ? -1 : 1));
  const addGroup = (g) => setPicked((s) => { const n = new Set(s); g.ids.forEach((id) => n.add(id)); return n; });

  const go = async () => {
    if (!template || !picked.size) return;
    setBusy(true);
    try {
      // a "weeks 5-8" program: staff pick week 5's Monday, week 1 (the stored start) is 4 weeks before
      const monday = mondayOf(start);
      const r = await assignProgram(template, [...picked], shiftDays(monday, -(first - 1) * 7), overrides);
      toast({ title: `${r.assigned} athlete${r.assigned === 1 ? '' : 's'} on ${template.name}`, description: `${template.weeks - first + 1} weeks from ${new Date(monday + 'T12:00:00').toLocaleDateString()}${r.skipped ? ` · ${r.skipped} already on it` : ''}.` });
      onOpenChange(false); onDone?.();
    } catch (e) { toast({ title: 'Could not assign', description: e.message }); }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Assign a program</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {!fixedTemplate && (
            <div className="space-y-1">
              <Label htmlFor="ap-t">Program</Label>
              <select id="ap-t" value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm">
                <option value="">Pick a program</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="ap-s">Week {first} starts</Label><Input id="ap-s" type="date" value={start} onChange={(e) => setStart(e.target.value)} /><p className="text-[11px] text-muted-foreground">Snaps to that week's Monday.</p></div>
            {template && template.days.map((d) => (
              <div key={d.key} className="space-y-1">
                <Label htmlFor={`ap-${d.key}`}>{d.label} on</Label>
                <select id={`ap-${d.key}`} value={overrides[d.key] ?? d.weekday} onChange={(e) => setOverrides({ ...overrides, [d.key]: Number(e.target.value) })} className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm">
                  {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{weekdayName(n)}</option>)}
                  <option value={0}>Skip (not this day)</option>
                </select>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="ap-q">Athletes</Label>
              {picked.size > 0 && <button type="button" onClick={() => setPicked(new Set())} className="text-xs text-muted-foreground underline">Clear ({picked.size})</button>}
            </div>
            {groups.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <span className="w-full text-[11px] text-muted-foreground">Add a whole group:</span>
                {groups.map((g) => (
                  <button key={g.key} type="button" onClick={() => addGroup(g)} className="rounded-full border border-primary/50 bg-primary/5 px-3 py-1.5 text-xs font-semibold hover:bg-primary/10">+ {g.label} ({g.ids.length})</button>
                ))}
              </div>
            )}
            <Input id="ap-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" autoComplete="off" />
            <div className="max-h-[42vh] space-y-1 overflow-y-auto rounded-lg border border-border p-1.5">
              {!athletes.length && <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Loading athletes…</p>}
              {shown.map((a) => {
                const already = onIt(a);
                const others = a.programs.filter((p) => p.template_id !== template?.id);
                return (
                  <label key={a.id} className={cn('flex min-h-[44px] items-start gap-3 rounded-md px-2 py-1.5 text-sm', already ? 'opacity-60' : 'cursor-pointer hover:bg-muted', picked.has(a.id) && 'bg-primary/5')}>
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={already || picked.has(a.id)} disabled={already} onChange={() => toggle(a.id)} />
                    <span className="min-w-0">
                      <span className="font-medium">{athleteName(a)}</span>{a.age ? <span className="text-muted-foreground"> · {a.age}</span> : null}
                      <span className="block text-xs text-muted-foreground">
                        {already ? 'Already on this program' : [
                          a.plan ? `${a.plan.name}${a.plan.failed ? ' (payment failed)' : ''}` : a.paying ? 'Class pack' : 'Not paying',
                          ...others.map((p) => `on ${p.name}`),
                        ].join(' · ')}
                      </span>
                    </span>
                  </label>
                );
              })}
              {athletes.length > 0 && !shown.length && <p className="p-2 text-xs text-muted-foreground">Nobody by that name.</p>}
            </div>
            <p className="text-[11px] text-muted-foreground">A program opens the app's workouts for that athlete, even if they aren't paying.</p>
          </div>
        </div>
        <DialogFooter><Button onClick={go} disabled={busy || !template || !picked.size}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Assign to ${picked.size}`}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
