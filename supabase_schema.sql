-- RepShield: Supabase schema. Run in Dashboard > SQL Editor. Safe to re-run.
-- Each row belongs to the signed-in user; no one else can read or change it.

create table if not exists public.athletes (
  id text primary key,
  name text not null,
  sport text not null default 'general',
  position text default 'General',
  dominant_leg text default 'Right',
  injury_history text default 'None',
  notes text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id text primary key,
  athlete_id text not null references public.athletes(id) on delete cascade,
  clinic_name text default 'RepShield',
  mode text not null default 'Strength AI',
  sport text not null default 'general',
  exercise text not null,
  duration_seconds integer default 0,
  total_reps integer default 0,
  max_risk_score integer default 0,
  avg_risk_score integer default 0,
  less_score integer default 0,
  jump_height_cm numeric(6,2) default 0,
  hang_time_ms integer default 0,
  ground_contact_ms integer default 0,
  rsi numeric(5,2) default 0,
  asymmetry_index integer default 0,
  max_valgus_collapse numeric(5,2) default 0,
  payload jsonb not null default '{}'::jsonb,   -- full report data (rep log, etc.)
  created_at timestamptz not null default now()
);

-- Ownership (upgrades the older open schema in place)
alter table public.athletes add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.sessions add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.sessions add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.athletes add column if not exists goal text;
alter table public.athletes add column if not exists focus_muscles text[] default '{}';
alter table public.athletes add column if not exists weight_kg numeric(5,1);
alter table public.athletes add column if not exists height_cm numeric(5,1);
alter table public.athletes drop column if exists user_email;
alter table public.sessions drop column if exists user_email;

create index if not exists idx_athletes_user on public.athletes(user_id);
create index if not exists idx_sessions_user on public.sessions(user_id, created_at desc);
create index if not exists idx_sessions_athlete on public.sessions(athlete_id);

alter table public.athletes enable row level security;
alter table public.sessions enable row level security;

drop policy if exists "Allow anon athlete access" on public.athletes;
drop policy if exists "Allow anon session access" on public.sessions;
drop policy if exists "Own athletes" on public.athletes;
drop policy if exists "Own sessions" on public.sessions;

create policy "Own athletes" on public.athletes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own sessions" on public.sessions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.athletes, public.sessions from anon;
