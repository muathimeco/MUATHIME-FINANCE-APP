"use strict";
const CACHE_NAME = "muathime-shell-v1";
const APP_SHELL = ["./index.html", "./manifest.webmanifest", "./icons/muathime-192.svg", "./icons/muathime-512.svg"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  // Never intercept Supabase, authentication, payment, or other cross-origin API requests.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
        }
        return response;
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  if (url.pathname.endsWith("/manifest.webmanifest") || url.pathname.includes("/icons/")) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
  }
});
