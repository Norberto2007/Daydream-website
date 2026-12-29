-- Run ONCE in Supabase SQL Editor AFTER:
-- 1) push-notifications-setup.sql has completed,
-- 2) the send-task-reminders Edge Function is deployed,
-- 3) you have generated a CRON_SECRET and added the same value to Edge Function secrets.
-- Replace all four values below. Do not share CRON_SECRET or any server secret.

select vault.create_secret('https://lcodhkljjcjjajqdezmy.supabase.co', 'daydream_project_url');
select vault.create_secret('sb_publishable_zfqyJEhJXzPuJJY1rwNXEQ_eXHKsr-v', 'daydream_publishable_key');
select vault.create_secret('wth6sKLymtzaqHzBFlFz0Modo1dU_jMsvfd_W1ZsCEk', 'daydream_cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Avoid creating duplicate schedules if this setup is run again.
select cron.unschedule(jobid)
from cron.job
where jobname = 'daydream-task-reminders';

select cron.schedule(
  'daydream-task-reminders',
  '* * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'daydream_project_url') || '/functions/v1/send-task-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'daydream_publishable_key'),
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'daydream_cron_secret')
      ),
      body := jsonb_build_object('triggered_at', now()),
      timeout_milliseconds := 10000
    ) as request_id;
  $$
);
