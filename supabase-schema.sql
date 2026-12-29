-- Daydream starter schema for Supabase.
-- Run in the Supabase SQL Editor only after creating a project.
-- Every user-owned table is protected by Row Level Security (RLS).

create table if not exists public.tasks (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  due_date date,
  due_time time,
  reminder_minutes integer,
  priority text not null default 'gentle',
  category text,
  notes text,
  is_done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.routine_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  group_name text not null check (group_name in ('morning','afternoon','evening')),
  title text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.routine_checkins (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  routine_item_id text not null references public.routine_items(id) on delete cascade,
  checkin_date date not null,
  is_complete boolean not null default true,
  unique (routine_item_id, checkin_date)
);

create table if not exists public.brain_thoughts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.journal_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  weather text,
  mood text,
  water_checkins integer[] not null default '{}',
  sleep_hours numeric(4,1),
  affirmation text,
  gratitude text,
  journal_text text,
  updated_at timestamptz not null default now(),
  unique (user_id, entry_date)
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  task_reminders boolean not null default true,
  routine_reminders boolean not null default false,
  journal_reminders boolean not null default false,
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text,
  updated_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.tasks enable row level security;
alter table public.routine_items enable row level security;
alter table public.routine_checkins enable row level security;
alter table public.brain_thoughts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "Users manage their own tasks" on public.tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own routine items" on public.routine_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own routine checkins" on public.routine_checkins
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own brain thoughts" on public.brain_thoughts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own journal entries" on public.journal_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own notification preferences" on public.notification_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage their own push subscriptions" on public.push_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists tasks_user_due_date_idx on public.tasks(user_id, due_date);
create index if not exists journal_entries_user_date_idx on public.journal_entries(user_id, entry_date desc);
create index if not exists routine_checkins_user_date_idx on public.routine_checkins(user_id, checkin_date);
