DAYDREAM — BACKGROUND PUSH NOTIFICATIONS
========================================

This package adds the next notification layer to the latest Daydream files you uploaded on December 29. It keeps your existing auth.js and task table design. It does not replace task synchronization.

WHAT IS INCLUDED
----------------
- Updated app.js: registers this device's push subscription to the currently signed-in account; keeps an open-app fallback; avoids marking a local reminder sent before it is displayed.
- Updated service-worker.js: cache version v6 and background push notification display/click handling.
- Updated index.html: explains background push and relabels the enable button.
- Updated supabase-config.js: preserves the existing Supabase URL and publishable key and adds a placeholder for the public VAPID key.
- push-notifications-setup.sql: creates account-protected device subscriptions and server-only delivery tracking.
- supabase/functions/send-task-reminders/index.ts: server-side reminder sender.
- push-cron-setup-template.sql: schedules the sender once per minute using Supabase Cron and Vault.
- vapid-key-generator.html: locally creates the VAPID key pair and CRON_SECRET.

IMPORTANT STATUS
----------------
The code package is prepared, but push delivery is NOT active until the SQL, Edge Function, secrets, Cron job, and website files have all been configured and deployed. I have syntax-checked the browser JavaScript; I have not deployed or live-tested this against your Supabase project or your devices.

SETUP — FOLLOW IN ORDER
-----------------------

STEP 1 — Add the push database tables
1. Open your Supabase Dashboard and select the Daydream-website project.
2. Open SQL Editor -> New query.
3. Open push-notifications-setup.sql from this package, copy the entire file, paste it into SQL Editor, and click Run.
4. This adds push_subscriptions and reminder_deliveries plus a server-side claim function. It does not drop or replace public.tasks.
5. Do not rerun task-sync-setup.sql unless you specifically need to rebuild the task table; your existing task sync is already working.

STEP 2 — Generate the private keys on your computer
1. Open vapid-key-generator.html in a current browser on your Windows computer.
2. Click Generate keys once.
3. Copy the VAPID public key, VAPID private key, and CRON_SECRET to a temporary private note while you complete the next steps.
4. Do not send these values to ChatGPT, put them in GitHub, or paste the private VAPID key / CRON_SECRET into any website JavaScript.
5. Use the same generated set for this Daydream project. Do not generate a new set for each device.

STEP 3 — Add the Edge Function secrets
1. In Supabase, open Edge Functions -> Secrets (the secrets management area for Edge Functions).
2. Add these secrets:
   VAPID_PUBLIC_KEY = the public key from the generator
   VAPID_PRIVATE_KEY = the private key from the generator
   VAPID_SUBJECT = mailto:YOUR_REAL_CONTACT_EMAIL
   CRON_SECRET = the CRON_SECRET from the generator
3. Replace YOUR_REAL_CONTACT_EMAIL with an email address you control.
4. Supabase normally provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to Edge Functions automatically. If your project does not provide them, add them as server-side Edge Function secrets from your Supabase project settings. Never put the service-role/secret key in GitHub or browser code.

STEP 4 — Deploy the reminder Edge Function
1. Open Supabase -> Edge Functions -> Create a new function.
2. Name it exactly: send-task-reminders
3. Open supabase/functions/send-task-reminders/index.ts from this package and copy its complete contents into the function editor.
4. Deploy the function.
5. In the function's settings, turn OFF the gateway's Verify JWT option for this function. The function checks its own CRON_SECRET bearer token before doing any work. Do not remove that check.
6. Confirm the function's secrets from Step 3 are present.

If you deploy with the Supabase CLI instead of the Dashboard editor, the included supabase/config.toml sets verify_jwt = false for this function. Do not deploy the function without that setting and its CRON_SECRET check.

STEP 5 — Add the public VAPID key to supabase-config.js
1. Open this package's supabase-config.js.
2. Find: window.DAYDREAM_VAPID_PUBLIC_KEY = "PASTE_PUBLIC_VAPID_KEY_HERE";
3. Replace only the placeholder with the VAPID PUBLIC key from Step 2.
4. Keep the existing Supabase Project URL and publishable key unchanged.
5. The public VAPID key is meant to be in browser code. The private VAPID key and CRON_SECRET are not.

STEP 6 — Configure the once-per-minute scheduler
1. Open push-cron-setup-template.sql.
2. Replace YOUR_PROJECT_REF in the project URL with the project reference from your Supabase Project URL (the part before .supabase.co).
3. Replace YOUR_SUPABASE_PUBLISHABLE_KEY with the publishable key already in your supabase-config.js.
4. Replace the PASTE_THE_SAME_CRON_SECRET_HERE value in the Vault secret statement with the CRON_SECRET from Step 2. The scheduled request reads that same value from Vault automatically.
5. Run the completed SQL once in Supabase SQL Editor.
6. If Supabase reports that Vault is unavailable, open Database -> Extensions and enable the Vault extension, then rerun the SQL. Also confirm pg_cron and pg_net are enabled.
7. The SQL creates a Cron job named daydream-task-reminders that calls the Edge Function every minute. Check Database -> Cron / Jobs to confirm it appears.

STEP 7 — Deploy the website files to GitHub Pages
Upload/replace these four files in the ROOT of your existing GitHub Pages repository:
- app.js
- service-worker.js
- index.html
- supabase-config.js

Keep auth.js unchanged. It is included in this package only as a reference copy; it does not need to be replaced. Do not upload the SQL files or the Edge Function source into the public website root. The supabase folder is server-side source, not part of the static website.

STEP 8 — Enable push on each device
1. Wait for GitHub Pages to finish deploying.
2. Open Daydream on the iPhone from its Home Screen icon (not from an in-app browser tab). Open Daydream on Windows in a supported browser.
3. Sign in, open Calendar -> Reminders & notifications, and tap Enable push notifications on each device.
4. Allow the browser notification permission when prompted.
5. Each device is registered separately to the signed-in account. Repeat on every device that should receive reminders.

TESTING
-------
After all setup steps are complete, create a test task with a due date/time a few minutes ahead and choose the reminder option that matches the due time (0 minutes). Close Daydream after enabling push on that device. The notification should be delivered by the browser's push service when the scheduled time arrives, provided the device is online and the browser/OS allows notifications.

A powered-off device cannot display a notification while it is off. A push provider may retain a message temporarily, but delivery after the device reconnects is not guaranteed. Background push availability also depends on the device OS, browser, PWA installation state, and notification settings.

TROUBLESHOOTING
---------------
- If the button says the VAPID setup is incomplete, confirm the public key placeholder was replaced in supabase-config.js and the latest file was deployed.
- If subscription saving fails, confirm push-notifications-setup.sql ran successfully and you are signed in.
- If no background notification arrives, check Edge Function logs, Cron job run details, and the VAPID / CRON_SECRET values. The public key in supabase-config.js must match the private key stored in Edge Function Secrets.
- If you change the VAPID key pair later, every device must create a new subscription. Do not change it casually.
- The task reminder time is interpreted in the time zone of each subscribed device. This is why each device stores its own time zone with its subscription.

SECURITY NOTES
--------------
- The push subscription endpoint and encryption keys are stored in Supabase and protected by Row Level Security so each signed-in account can manage only its own subscriptions.
- Delivery records are not readable or writable by ordinary signed-in users.
- The service-role/secret key, VAPID private key, and CRON_SECRET must remain server-side.
- This package has not been live-tested against your Supabase project. Verify the SQL, function deployment, scheduler, and device test before relying on reminders for important events.
