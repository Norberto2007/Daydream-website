-- Daydream background push notifications.
-- Run AFTER task-sync-setup.sql. This does not modify or replace public.tasks.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  subscription jsonb not null,
  device_label text not null default 'This device',
  timezone text not null default 'UTC',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create index if not exists push_subscriptions_user_enabled_idx
  on public.push_subscriptions(user_id, enabled);

alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Delivery records are server-managed only; browser accounts cannot read or alter them.
create table if not exists public.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  task_id text not null,
  reminder_at timestamptz not null,
  status text not null default 'processing' check (status in ('processing', 'sent', 'failed')),
  attempts integer not null default 1,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, task_id, reminder_at)
);

alter table public.reminder_deliveries enable row level security;
revoke all on public.reminder_deliveries from anon, authenticated;
grant select, insert, update, delete on public.reminder_deliveries to service_role;

-- Atomically claims a reminder so overlapping scheduler runs do not normally send duplicates.
-- Failed sends and stale processing claims can be retried.
create or replace function public.claim_daydream_reminder(
  p_subscription_id uuid,
  p_task_id text,
  p_reminder_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_id uuid;
  owner_id uuid;
begin
  select user_id into owner_id
  from public.push_subscriptions
  where id = p_subscription_id and enabled = true;

  if owner_id is null then
    return null;
  end if;

  insert into public.reminder_deliveries as existing (
    user_id, subscription_id, task_id, reminder_at, status, attempts, updated_at
  ) values (
    owner_id, p_subscription_id, p_task_id, p_reminder_at, 'processing', 1, now()
  )
  on conflict (subscription_id, task_id, reminder_at)
  do update set
    status = 'processing',
    attempts = existing.attempts + 1,
    updated_at = now(),
    last_error = null
  where existing.status = 'failed'
     or (existing.status = 'processing'
         and existing.updated_at < now() - interval '5 minutes')
  returning id into claimed_id;

  return claimed_id;
end;
$$;

revoke all on function public.claim_daydream_reminder(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_daydream_reminder(uuid, text, timestamptz) to service_role;
