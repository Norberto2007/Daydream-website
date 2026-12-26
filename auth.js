(() => {
  const $ = id => document.getElementById(id);
  const app = document.querySelector(".app-shell");
  const screen = $("authScreen");
  const form = $("authForm");
  const signOutDialog = $("signOutDialog");
  if (!app || !screen || !form) return;

  const url = window.DAYDREAM_SUPABASE_URL || "";
  const key = window.DAYDREAM_SUPABASE_ANON_KEY || "";
  const configured = url.startsWith("https://") && key && !key.includes("YOUR_");
  let client = null;
  let mode = "signin";
  let signingOut = false;
  let lastShownUserId = null;

  function message(text, isError = false) {
    $("authMessage").textContent = text;
    $("authMessage").classList.toggle("error", isError);
  }

  function showScreen() {
    app.hidden = true;
    app.inert = true;
    app.setAttribute("aria-hidden", "true");
    screen.hidden = false;
    window.DAYDREAM_USER = null;
    lastShownUserId = null;
    closeSignOutDialog();
  }

  function showApp(session) {
    if (!session?.user) return showScreen();
    const changedUser = lastShownUserId !== session.user.id;
    screen.hidden = true;
    app.hidden = false;
    app.inert = false;
    app.removeAttribute("aria-hidden");
    window.DAYDREAM_USER = session.user;
    lastShownUserId = session.user.id;
    if (changedUser) {
      document.dispatchEvent(new CustomEvent("daydream:authenticated", { detail: { user: session.user } }));
    }
    const profile = document.querySelector(".profile");
    if (profile) {
      const strong = profile.querySelector("strong");
      const small = profile.querySelector("small");
      if (strong) strong.textContent = session.user.email || "Your space";
      if (small) small.textContent = "Signed in";
    }
  }

  function setMode(next) {
    mode = next;
    const signup = mode === "signup";
    $("showSignIn").classList.toggle("active", !signup);
    $("showSignUp").classList.toggle("active", signup);
    $("authHeading").textContent = signup ? "Create your space" : "Welcome to Daydream";
    $("authDescription").textContent = signup ? "Create an account to keep your Daydream space with you." : "Sign in to access your space from all your devices.";
    $("authSubmit").textContent = signup ? "Create account" : "Sign in";
    $("authConfirmWrap").hidden = !signup;
    $("authConfirm").required = signup;
    $("authPassword").autocomplete = signup ? "new-password" : "current-password";
    $("authForgot").hidden = signup;
    message("");
  }

  function openSignOutDialog() {
    if (!client || !window.DAYDREAM_USER) return;
    signOutDialog.hidden = false;
    document.body.classList.add("dialog-open");
    $("cancelSignOut").focus();
  }

  function closeSignOutDialog() {
    if (!signOutDialog) return;
    signOutDialog.hidden = true;
    document.body.classList.remove("dialog-open");
  }

  async function signOut() {
    if (!client || signingOut) return;
    signingOut = true;
    const button = $("confirmSignOut");
    button.disabled = true;
    button.textContent = "Signing out…";
    try {
      // Only end this browser/device session, not the user's other devices.
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
      showScreen();
      setMode("signin");
      message("You've been signed out.");
      window.scrollTo?.(0, 0);
    } catch (error) {
      closeSignOutDialog();
      alert(error.message || "We couldn't sign you out. Please try again.");
    } finally {
      signingOut = false;
      button.disabled = false;
      button.textContent = "Sign out";
    }
  }

  $("showSignIn").addEventListener("click", () => setMode("signin"));
  $("showSignUp").addEventListener("click", () => setMode("signup"));
  $("daydreamSignOut")?.addEventListener("click", openSignOutDialog);
  $("cancelSignOut")?.addEventListener("click", closeSignOutDialog);
  $("confirmSignOut")?.addEventListener("click", signOut);
  signOutDialog?.querySelectorAll("[data-close-signout]").forEach(el => el.addEventListener("click", closeSignOutDialog));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && signOutDialog && !signOutDialog.hidden) closeSignOutDialog();
  });

  $("authForgot").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    if (!email) return message("Enter your email address first.", true);
    if (!client) return message("Connect your Supabase project first.", true);
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname + "?password-reset=1"
    });
    message(error ? error.message : "If an account exists for that email, a password-reset link has been sent.", !!error);
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    const button = $("authSubmit");
    if (mode === "signup" && password !== $("authConfirm").value) return message("Those passwords don't match.", true);
    if (!client) return message("Daydream isn't connected to Supabase yet. Follow the setup instructions in README.txt.", true);
    button.disabled = true;
    message(mode === "signup" ? "Creating your account…" : "Signing in…");
    try {
      const result = mode === "signup"
        ? await client.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + window.location.pathname } })
        : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        message("Check your email to confirm your account, then return here to sign in.");
      } else if (result.data.session) {
        showApp(result.data.session);
      } else {
        message("Account request completed. Please sign in.");
        setMode("signin");
      }
    } catch (error) {
      message(error.message || "Something went wrong. Please try again.", true);
    } finally {
      button.disabled = false;
    }
  });

  async function start() {
    // Fail closed: the application is hidden before any asynchronous auth check.
    showScreen();
    if (!configured || !window.supabase?.createClient) {
      message("Setup needed: add your Supabase Project URL and publishable/anon key to supabase-config.js.", true);
      return;
    }
    client = window.supabase.createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    client.auth.onAuthStateChange((event, session) => {
      if (session?.user) showApp(session);
      else if (["INITIAL_SESSION", "SIGNED_OUT", "USER_DELETED"].includes(event) || !session) showScreen();
    });

    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.user) showScreen();
    else showApp(data.session);

    if (new URLSearchParams(location.search).has("password-reset")) {
      showScreen();
      setMode("signin");
      message("Use the password recovery link to return here. Password update form is the next setup step.");
    }
  }

  // Re-check after a browser restores a page from its back/forward cache.
  window.addEventListener("pageshow", async () => {
    if (!client) return showScreen();
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.user) showScreen();
    else showApp(data.session);
  });

  window.DaydreamAuth = {
    get client() { return client; },
    openSignOutDialog,
    async signOut() { openSignOutDialog(); }
  };

  setMode("signin");
  start();
})();
