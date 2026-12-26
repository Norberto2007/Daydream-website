(() => {
  const $ = id => document.getElementById(id);
  const app = document.querySelector(".app-shell");
  const screen = $("authScreen");
  const form = $("authForm");
  if (!app || !screen || !form) return;

  const url = window.DAYDREAM_SUPABASE_URL || "";
  const key = window.DAYDREAM_SUPABASE_ANON_KEY || "";
  const configured = url.startsWith("https://") && key && !key.includes("YOUR_");
  let client = null;
  let mode = "signin";

  function message(text, isError = false) {
    $("authMessage").textContent = text;
    $("authMessage").classList.toggle("error", isError);
  }
  function showScreen() {
    app.hidden = true;
    screen.hidden = false;
  }
  function showApp(session) {
    screen.hidden = true;
    app.hidden = false;
    window.DAYDREAM_USER = session.user;
    document.dispatchEvent(new CustomEvent("daydream:authenticated", { detail: { user: session.user } }));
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

  $("showSignIn").addEventListener("click", () => setMode("signin"));
  $("showSignUp").addEventListener("click", () => setMode("signup"));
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
    if (!configured || !window.supabase?.createClient) {
      showScreen();
      message("Setup needed: add your Supabase Project URL and publishable/anon key to supabase-config.js.", true);
      return;
    }
    client = window.supabase.createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) showScreen();
    else showApp(data.session);
    client.auth.onAuthStateChange((event, session) => {
      if (session) showApp(session);
      else if (event === "SIGNED_OUT") showScreen();
    });
    if (new URLSearchParams(location.search).has("password-reset")) {
      showScreen();
      setMode("signin");
      message("Use the password recovery link to return here. Password update form is the next setup step.");
    }
  }

  // Public API for the account menu added in a later pass.
  window.DaydreamAuth = {
    get client() { return client; },
    async signOut() {
      if (!client) return;
      const { error } = await client.auth.signOut();
      if (error) message(error.message, true);
    }
  };
  setMode("signin");
  start();
})();
