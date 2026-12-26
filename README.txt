DAYDREAM — ACCOUNT STAGE (AUTHENTICATION FOUNDATION)

Included:
- Sign-in and create-account screen
- Email/password authentication using Supabase Auth
- Remembered sessions and sign-out
- Password-reset email request
- Required sign-in gate before opening the existing app
- Protected dashboard stays hidden until Supabase confirms a session
- Sign-out confirmation dialog and visible mobile-friendly sign-out button
- Sign-out returns to the account screen and only ends the current device session
- Existing Daydream app files and database schema retained

IMPORTANT:
This is an authentication foundation. Cloud synchronization of tasks, routines,
Brain Dump, and journal content is NOT connected yet. Existing app data still
uses this browser's local storage. Do not delete browser data during testing.

SETUP:
1. Create a Supabase project at https://supabase.com/dashboard.
2. In Supabase Project Settings > API, copy the Project URL and publishable
   key (or legacy anon key).
3. Edit supabase-config.js and replace both placeholders.
   Never use the service_role or secret key in browser JavaScript.
4. In Supabase Authentication > URL Configuration, set your deployed HTTPS
   site URL as the Site URL and add it to Redirect URLs.
5. In Authentication > Providers, ensure Email is enabled.
6. Deploy the folder to your HTTPS host and test sign-up, email confirmation,
   sign-in, refresh persistence, forgot-password email, and sign-out.

DATABASE:
The included supabase-schema.sql is the starter data schema for the next
milestone. Run it in the Supabase SQL Editor when ready to enable cloud data.
The app does not write to those tables yet.

SECURITY:
The browser key is designed to be public; Row Level Security is essential.
Never put a service_role/secret key in this project. Do not collect journal
content or other personal data until privacy and data controls are ready.

LIMITATION:
The password recovery email request is wired, but the dedicated password
update screen after returning from the recovery link still needs implementation.
