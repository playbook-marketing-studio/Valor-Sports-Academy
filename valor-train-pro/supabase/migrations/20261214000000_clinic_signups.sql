-- Clinic sign-ups (O-line clinic, winter break 2026, Omar 12/14): one link from an Instagram DM, pick a day, pay $30.
-- Kept OUT of payments on purpose: a payments row counts toward athlete_enrolled() and log_class_visit(), and one
-- with no class count means unlimited classes. A clinic is neither class credit nor an app unlock.
-- Only fn clinic (service role) writes this table. Parents read their own rows, staff read all.
create table if not exists public.clinic_signups (
  id uuid primary key default gen_random_uuid(),
  clinic_key text not null,                  -- settings.clinics.items[].key, e.g. 'oline'
  clinic_title text not null,                -- snapshot, e.g. 'O-line clinic'
  day_key text not null,                     -- settings.clinics.items[].days[].key, e.g. 'oline_1229'
  day_label text not null,                   -- snapshot, e.g. 'Tue, Dec 29, 11 AM to noon · K to 6th grade'
  athlete_id uuid not null references public.athletes(id),
  parent_id uuid references auth.users(id) on delete set null,   -- the login that paid
  amount_cents int not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'canceled', 'refunded')),
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists clinic_signups_day_idx on public.clinic_signups (clinic_key, day_key, status);
create index if not exists clinic_signups_athlete_idx on public.clinic_signups (athlete_id);
create index if not exists clinic_signups_parent_idx on public.clinic_signups (parent_id);
alter table public.clinic_signups enable row level security;
drop policy if exists clinic_signups_read on public.clinic_signups;
create policy clinic_signups_read on public.clinic_signups for select using (parent_id = auth.uid() or public.is_admin());
grant select on public.clinic_signups to authenticated;
