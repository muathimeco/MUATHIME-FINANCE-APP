"use strict";
const CACHE_NAME = "muathime-shell-v5";
const APP_SHELL = [
  "./index.html",
  "./manifest.webmanifest",
  "./icons/muathime-192.svg",
  "./icons/muathime-512.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("muathime-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Never cache authentication, financial APIs, payment endpoints or other origins.
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(new Request(request, { cache: "no-store" })).then(response => {
        if (!response || !response.ok) return response;
        const copy = response.clone();
        return caches.open(CACHE_NAME)
          .then(cache => cache.put("./index.html", copy).catch(() => {}))
          .then(() => response);
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  const isAppAsset =
    url.pathname.endsWith("/manifest.webmanifest") ||
    url.pathname.endsWith("/service-worker.js") ||
    url.pathname.includes("/icons/");

  if (isAppAsset) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(response => {
          if (!response || !response.ok) return response;
          const copy = response.clone();
          return caches.open(CACHE_NAME)
            .then(cache => cache.put(request, copy).catch(() => {}))
            .then(() => response);
        });
      })
    );
  }
});
