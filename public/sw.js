// Keeps the app's own files so Seed opens with no signal. Calls to Supabase
// always go to the network. Bump SHELL when the file list changes.

const SHELL = "seed-shell-v6";
const FILES = [
  "/", "/style.css", "/scan.js", "/intake.js", "/fridges.js", "/store.js", "/reports.js", "/app.js", "/config.js", "/vendor/supabase-2.117.2.js",
  "/vendor/barcode-detector-3.2.6.js", "/vendor/zxing-reader-3.1.9.wasm",
  "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, so a deploy shows up on the next open. The cache answers
// only when the network can't. Join links open the app page itself.

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const key = e.request.mode === "navigate" ? "/" : url.pathname;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok && FILES.includes(key)) {
          const copy = res.clone();
          caches.open(SHELL).then(c => c.put(key, copy));
        }
        return res;
      })
      .catch(() => caches.match(key).then(hit => hit ?? Response.error()))
  );
});
