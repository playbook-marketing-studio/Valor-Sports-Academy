import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { clinicFn, money } from '@/lib/clinic';

const STATUS = { paid: 'Paid', pending: 'Paying now', canceled: 'Not paid', refunded: 'Refunded' };

/**
 * Who signed up for each clinic day (O-line clinic, 12/14/2026). Separate from Enrollment and payments:
 * clinic money is never class credit. Refunds: refund the charge in Stripe, then "Mark refunded" here.
 */
export default function AdminClinic() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [showAll, setShowAll] = useState(false);
  const load = () => clinicFn({ action: 'list' }).then(setData).catch((e) => { toast({ title: 'Could not load sign-ups', description: e.message }); setData({ clinics: [], signups: [] }); });
  useEffect(() => { load(); }, []);

  const mark = async (s, status) => {
    if (!window.confirm(status === 'refunded' ? `Mark ${s.athlete.name} refunded? Refund the $ in Stripe first; this only updates the list.` : `Take ${s.athlete.name} off the list?`)) return;
    setBusy(s.id);
    try { await clinicFn({ action: 'mark', id: s.id, status }); await load(); }
    catch (e) { toast({ title: 'Could not update', description: e.message }); }
    finally { setBusy(''); }
  };
  const copyLink = (key) => {
    const url = `${window.location.origin}/clinic/${key}`;
    navigator.clipboard?.writeText(url).then(() => toast({ title: 'Link copied', description: url }), () => toast({ title: url }));
  };

  if (!data) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl">Clinic sign-ups</h1>
        <p className="mt-1 text-sm text-muted-foreground">Paid online through the clinic link. These are not class packs: they don't add classes or unlock workouts. To refund, refund the charge in Stripe, then mark it here.</p>
      </div>
      {!data.clinics.length && <p className="text-sm">No clinic is set up right now.</p>}
      {data.clinics.map((c) => {
        const rows = data.signups.filter((s) => s.clinic_key === c.key);
        return (
          <div key={c.key} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl">{c.title}</h2>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => copyLink(c.key)}><Copy className="h-3.5 w-3.5" /> Copy sign-up link</Button>
            </div>
            {c.days.map((d) => {
              const paid = rows.filter((s) => s.day_key === d.key && s.status === 'paid');
              const other = rows.filter((s) => s.day_key === d.key && s.status !== 'paid' && (showAll || s.status === 'pending'));
              return (
                <Card key={d.key}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-lg">{d.label}</CardTitle>
                    <p className="text-sm text-muted-foreground">{paid.length} signed up{d.cap ? ` of ${d.cap} spots` : ''} · {money(paid.reduce((n, s) => n + s.amount_cents, 0))} paid</p>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {!paid.length && !other.length && <p className="text-sm text-muted-foreground">Nobody yet.</p>}
                    {[...paid, ...other].map((s) => (
                      <div key={s.id} className={cn('flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2', s.status !== 'paid' && 'opacity-70')}>
                        <div className="min-w-0 text-sm">
                          <Link to={`/admin/athletes/${s.athlete.id}`} className="font-semibold hover:underline">{s.athlete.name || 'Athlete'}</Link>
                          {s.athlete.age ? <span className="text-muted-foreground"> · age {s.athlete.age}</span> : null}
                          {s.athlete.is_example ? <span className="text-muted-foreground"> · test</span> : null}
                          <p className="text-xs text-muted-foreground">{[s.athlete.parent_name, s.athlete.parent_phone, s.athlete.parent_email].filter(Boolean).join(' · ')}</p>
                          <p className="text-xs text-muted-foreground">{STATUS[s.status] || s.status}{s.paid_at ? ` ${new Date(s.paid_at).toLocaleDateString()}` : ''} · {money(s.amount_cents)}</p>
                        </div>
                        {s.status === 'paid' && <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => mark(s, 'refunded')}>Mark refunded</Button>}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        );
      })}
      <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs text-muted-foreground underline">{showAll ? 'Hide unpaid and refunded' : 'Show unpaid and refunded too'}</button>
    </div>
  );
}
