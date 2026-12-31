"use strict";

const CACHE_PREFIX = "nd-tools-shell-";
const CACHE_VERSION = "v6";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./nd-design-system.css",
  "./nd-theme.js",
  "./nd-logo.svg",
  "./vendor/pdf-lib.min.js",
  "./vendor/jspdf.umd.min.js",
  "./vendor/supabase.js",
  "./vendor/html5-qrcode.min.js",
  "./vendor/qrcode.min.js",
  "./vendor/math.js",
  "./vendor/cropper.min.js",
  "./vendor/cropper.min.css",
  "./script.js",
  "./html-live-editor.css",
  "./html-live-editor.js",
  "./accessibility.js",
  "./mobile-accessibility.js",
  "./ai-tools.js",
  "./image-tools.js",
  "./category.js",
  "./donate.js",
  "./app-update.js",
  "./pdf-tools.html",
  "./favicon.ico",
  "./nd-tools-favicon-512.png",
  "./manifest.webmanifest"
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
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // ND AI is a frequently updated app. Never serve its HTML, scripts or styles
  // from the parent ND TOOLS PWA cache; let the browser fetch them directly.
  const ndAiPath = new URL("./nd-ai/", self.location.href).pathname;
  if (url.pathname.startsWith(ndAiPath)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);
          return cachedPage || caches.match("./index.html");
        })
    );
    return;
  }

  // Network-first keeps published fixes and new tool assets from being hidden
  // behind an old cache, while still allowing offline fallback.
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        return new Response("", {status: 504, statusText: "Offline and not cached"});
      })
  );
});
