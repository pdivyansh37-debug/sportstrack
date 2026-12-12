-- ACL-Shield & AdaptiFit • Supabase PostgreSQL Schema
-- Run this in your Supabase Dashboard -> SQL Editor

create table if not exists public.athletes (
  id text primary key,
  user_email text not null default 'guest@aclshield.local',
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
  user_email text not null default 'guest@aclshield.local',
  clinic_name text default 'ACL-Shield Movement Lab',
  mode text not null default 'ACL-Shield',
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
  created_at timestamptz not null default now()
);

create index if not exists idx_athletes_user_email on public.athletes(user_email);
create index if not exists idx_sessions_athlete_id on public.sessions(athlete_id);

-- Enable Row Level Security (RLS)
alter table public.athletes enable row level security;
alter table public.sessions enable row level security;

-- Pilot/Client-side access policies (restrict further with Supabase Auth JWT when ready)
drop policy if exists "Allow anon athlete access" on public.athletes;
create policy "Allow anon athlete access" on public.athletes
  for all using (true) with check (true);

drop policy if exists "Allow anon session access" on public.sessions;
create policy "Allow anon session access" on public.sessions
  for all using (true) with check (true);
