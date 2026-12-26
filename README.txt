DAYDREAM - MOBILE TASK SYNC / REFRESH FIX

This update addresses three related mobile-browser issues:
- A successful task upload should report "Tasks synced" rather than leaving a stale attention status after an unnecessary second query.
- The Tasks page and Home dashboard refresh when cloud task data changes.
- The page refreshes cloud tasks when the browser tab becomes visible, regains focus, returns from the back/forward cache, or reconnects to the internet. Supabase Realtime is also used when available.
- The service worker cache is advanced to v5 and uses network-first loading for the app shell, so deployed JavaScript and CSS updates are not hidden behind an older cached copy.

INSTALLATION
1. Download and unzip this package.
2. Open your Daydream GitHub repository.
3. Upload the two files from this folder: app.js and service-worker.js.
4. Keep the filenames exactly the same and confirm GitHub replaces the existing files.
5. Commit the changes to the main branch.
6. Wait for GitHub Pages to finish publishing, then close and reopen Daydream in the phone's browser.

IMPORTANT
- Do not replace or delete supabase-config.js.
- No Supabase SQL changes are required.
- No account data or localStorage records are intentionally cleared.
- This package was syntax-checked and its ZIP contents verified. It has not been live-tested against your Supabase project or on your specific phones.
