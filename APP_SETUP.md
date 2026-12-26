# Daydream app conversion — Stage 1 foundation

## What is included in this stage
- Brain Dump now combines quick saved thoughts and a dated daily journal.
- Journal fields: weather, mood, water check-ins, sleep hours, affirmation, gratitude, and lined journal text.
- Journal entries save separately by date in this prototype's browser storage.
- PWA manifest, app icon, install prompt, and a service worker app-shell cache.
- Starter Supabase database schema with per-user Row Level Security policies.

## Important status
This is the first foundation stage, not the finished multi-device app.
- Sign-in is not active yet.
- Cloud synchronization is not active yet.
- Push notifications while the app is closed are not active yet.
- Existing tasks, routines, quick thoughts, and journal entries still use local browser storage.
- The service worker can cache the app shell, but offline data synchronization needs a later sync layer.
- Push event handling is prepared, but it cannot send reminders until a secure server-side push sender and user subscriptions are configured.

## Next setup steps
1. Create a Supabase project.
2. Open the SQL Editor and run `supabase-schema.sql`.
3. Keep the project's secret/service-role key private. Never put it in browser JavaScript.
4. Configure the app's public project URL and publishable/anon key in a later auth integration step.
5. Add sign-up, sign-in, sign-out, password recovery, and a required-auth gate.
6. Build a migration/import path so existing local data can be moved into the signed-in account before switching storage.
7. Add a server-side push sender, VAPID keys, subscription management, and scheduled jobs.
8. Test backup, account deletion, access control, offline behavior, and multi-device conflict handling.

## Running locally
A service worker will not run from a `file://` URL. Deploy to an HTTPS host (such as your existing static hosting) or use a local development server. The normal browser preview can still open `index.html`, but PWA installation and service-worker features require a secure context.

## Privacy design
Journal mood, sleep, gratitude, and personal writing are private user content. Keep row-level security enabled, collect only what the app needs, provide clear privacy controls, and do not use journal content for advertising or unrelated profiling.
