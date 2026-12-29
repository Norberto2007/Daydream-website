-- Daydream task synchronization setup. Run in Supabase SQL Editor.
-- Safe to run more than once. The publishable/anon key is used by the app;
-- never put a service-role or secret key in browser code.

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

alter table public.tasks enable row level security;
grant select, insert, update, delete on public.tasks to authenticated;

drop policy if exists "Users manage their own tasks" on public.tasks;
create policy "Users manage their own tasks" on public.tasks
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists tasks_user_due_date_idx on public.tasks(user_id, due_date);
