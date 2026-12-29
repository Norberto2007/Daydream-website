const CACHE_NAME = "daydream-shell-v6";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./auth.js",
  "./supabase-config.js",
  "./manifest.json",
  "./daydream-icon.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const pathname = url.pathname;
  const isAppShell = request.mode === "navigate" ||
    /\/(index\.html|app\.js|auth\.js|styles\.css|supabase-config\.js|service-worker\.js)$/.test(pathname);
  if (isAppShell) {
    // Prefer the newest deployed files; use the cached copy only when offline.
    event.respondWith(fetch(request).then(response => {
      if (response && response.status === 200 && response.type === "basic") {
        caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      }
      return response;
    }).catch(() => caches.match(request).then(cached => cached || caches.match("./index.html"))));
    return;
  }
  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response && response.status === 200 && response.type === "basic") {
        caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      }
      return response;
    }).catch(() => caches.match("./index.html")))
  );
});

// Background push reminders are sent by the Supabase Edge Function.
self.addEventListener("push", event => {
  let payload = { title: "Daydream reminder", body: "You have a task coming up.", url: "./" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (_) {
    if (event.data) payload.body = event.data.text();
  }
  event.waitUntil(self.registration.showNotification(payload.title || "Daydream reminder", {
    body: payload.body || "You have a task coming up.",
    icon: "./daydream-icon.svg",
    badge: "./daydream-icon.svg",
    tag: payload.tag || payload.taskId || "daydream-reminder",
    renotify: false,
    data: { url: payload.url || "./" }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.href).href;
  event.waitUntil(self.clients.matchAll({ type:"window", includeUncontrolled:true }).then(clients => {
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) { existing.navigate(target); return existing.focus(); }
    return self.clients.openWindow(target);
  }));
});
