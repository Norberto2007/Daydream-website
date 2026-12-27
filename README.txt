DAYDREAM — MOBILE TASK SYNC PATCH

This patch is based on the current app.js you uploaded on December 27.

WHAT IT CORRECTS
- A cloud refresh request is no longer silently lost when another refresh is already running.
- A task-sync request that arrives during an active upload is queued and retried after the active upload finishes.
- The upload queue is re-read after each network operation, so a newer edit made while an older edit is uploading is not overwritten by the older queue snapshot.
- A successful cloud refresh retries any remaining queued task changes.
- Opening Home or My Tasks triggers a cloud refresh, in addition to the existing focus, pageshow, online, visibility, and Realtime refresh triggers.

INSTALLATION
1. Download and unzip this package.
2. Upload the included app.js to the root of your Daydream GitHub repository.
3. Keep the filename exactly app.js and replace the existing file.
4. Do not replace auth.js, supabase-config.js, index.html, or your SQL files for this patch.
5. Commit the change to the main branch and wait for GitHub Pages to publish.
6. Close Daydream on the phone, reopen it in the browser, sign in, and test a task change between desktop and phone.

IMPORTANT
- No database or Supabase SQL changes are required.
- The patch does not clear localStorage or delete existing tasks.
- JavaScript syntax was checked locally. This has not been live-tested against your Supabase project or on your devices.
- Keep your current auth.js and supabase-config.js unchanged.
