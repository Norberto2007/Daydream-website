# Daydream — account and task-sync setup

## Included
- Required Supabase email/password sign-in and sign-out confirmation.
- Protected application shell that remains hidden until a session is confirmed.
- Task cloud synchronization for create, edit, completion, and deletion.
- Per-account task storage in the browser and a retry queue for offline changes.
- Existing Daydream task views, filters, search, calendar display, and dashboard.
- PWA manifest, service worker, and app icon.

## Required Supabase setup
1. Open the Supabase SQL Editor.
2. Run the complete contents of `task-sync-setup.sql`.
3. Confirm `public.tasks` exists and Row Level Security is enabled.
4. Keep `supabase-config.js` in the repository root with the Project URL and publishable key (or legacy anon key). Never use a secret/service-role key in browser code.

## Deploy
Upload the project files from the ZIP to the root of the GitHub Pages repository. Keep the existing `supabase-config.js` unchanged; it is excluded from the ZIP because it contains project-specific connection settings. Commit and wait for Pages to deploy.

## Data migration
On the first authenticated sign-in from a browser that still has the original Daydream local task data, the app imports those tasks into that signed-in account. After that, each account uses a separate local storage key and its own Supabase rows. Do not clear browser storage until you have verified the cloud copy.

## Current sync scope
Only tasks synchronize in this milestone. Routines, Brain Dump thoughts, journal entries, color preferences, and notification preferences remain local until later milestones.

## Offline behavior
Task changes are saved locally and queued per account when a write cannot be sent immediately. The app retries the queue when the browser comes online. Check the status in the top bar; do not assume a change has reached the cloud until it says `Tasks synced`.

## Security
The `tasks` table has Row Level Security enabled. The policy restricts reads and writes to rows where `auth.uid() = user_id`. The publishable/anon key may be used in the browser; the service-role/secret key must never be used in client-side JavaScript.
