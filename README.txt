DAYDREAM — TASK CLOUD SYNCHRONIZATION MILESTONE

WHAT THIS UPDATE ADDS
- Tasks are stored in Supabase and linked to the signed-in user.
- New tasks, edits, completion changes, and deletions synchronize.
- Existing browser tasks are imported into the first account that signs in
  on that browser.
- Tasks are loaded from the account's cloud data on later sign-ins/devices.
- Offline task changes are queued locally and retried when internet returns.
- A status label in the top bar shows whether tasks are syncing or synced.
- Existing task search, filters, calendar display, and dashboard summaries remain.

IMPORTANT: THIS MILESTONE ONLY SYNCHRONIZES TASKS.
Routines, Brain Dump thoughts, journal entries, themes, and notification
preferences are not yet synchronized across devices. They will be handled in
separate milestones.

SETUP
1. In Supabase, open SQL Editor.
2. Open task-sync-setup.sql from this package, copy all of its contents, and
   run it in the SQL Editor. It creates/updates the tasks table, enables RLS,
   grants the authenticated role access, and applies a per-user policy.
3. Keep your existing supabase-config.js in the GitHub repository root. It
   must contain your Project URL and publishable key (or legacy anon key).
   This file is intentionally not included in the ZIP. Never use a secret or
   service_role key in browser JavaScript.
4. Upload/replace the project files from this ZIP in your GitHub Pages repo.
   Keep supabase-config.js unchanged.
5. Commit the changes and wait for GitHub Pages to finish deploying.
6. Sign in and look for “Tasks synced” in the top navigation.
7. Create a test task, edit it, mark it complete, then delete it.
8. Open Daydream on another device/browser, sign in with the same account,
   and confirm the task list matches.

LOCAL DATA MIGRATION
The first account that signs in on a browser receives the tasks that were
already saved in that browser. Once a browser has been associated with an
account, its task data is stored under that account's local storage key.
When another account signs in on the same browser, that account loads its
own cloud tasks instead of inheriting the previous account's task list.
Do not clear browser storage until you have confirmed the cloud copy exists.

OFFLINE BEHAVIOR
Task edits are saved locally and placed in a per-account outbox while offline.
The app retries queued changes when the browser comes online. Keep the app
open until the status shows that the pending changes have synchronized.

SECURITY
The browser publishable/anon key is designed to be public. Row Level Security
is what prevents one account from reading or changing another account's tasks.
Never place a Supabase secret or service_role key in client-side files.
