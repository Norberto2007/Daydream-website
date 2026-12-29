DAYDREAM — Sync Status Correction

Install:
1. Replace the existing app.js in the root of your GitHub repository with this app.js.
2. Do not replace supabase-config.js or change Supabase tables/policies.
3. Commit the change and wait for GitHub Pages to publish.
4. On the phone, close the Daydream tab, reopen it, and refresh the page. If the old status remains, clear the browser's cached site data for the Daydream site and sign in again.

This patch preserves the existing task data and sync schema. It makes a refresh request wait if another refresh is already running, and it reconciles the status after a successful cloud read: no pending local operations means “Tasks synced”; pending operations trigger another upload attempt.

Validation: JavaScript syntax checked with Node. Not live-tested against the user's Supabase project.
