"use strict";

// This service worker is scoped only to /nd-tools/nd-ai/.
// Do not cache HTML, JavaScript, CSS or API responses: always read the latest
// published assets from GitHub Pages to prevent stale client code.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(fetch(new Request(request, { cache: "no-store" })));
});
