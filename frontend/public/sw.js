const CACHE_NAME = "tts-v3-shell-v2";
const FALLBACK_SHELL_ASSETS = ["/", "/index.html", "/manifest.webmanifest"];

async function precacheBuildAssets(cache) {
  try {
    const manifestResp = await fetch("/precache-manifest.json", {
      cache: "no-store",
    });
    if (manifestResp.ok) {
      const manifest = await manifestResp.json();
      if (Array.isArray(manifest.assets) && manifest.assets.length > 0) {
        await cache.addAll(manifest.assets);
        return;
      }
    }
  } catch {
    // Fall back to static app shell list if precache manifest is unavailable.
  }
  await cache.addAll(FALLBACK_SHELL_ASSETS);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => precacheBuildAssets(cache))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never cache non-GET, API traffic, authenticated requests, or sensitive household paths.
  if (
    request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    request.headers.has("Authorization") ||
    request.headers.has("X-Official-Token") ||
    url.pathname.includes("household")
  ) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (
          networkResponse.ok &&
          url.origin === self.location.origin &&
          !networkResponse.headers.has("Set-Cookie")
        ) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("/index.html");
          if (shell) return shell;
        }
        return new Response("Offline application shell unavailable", {
          status: 503,
        });
      })
  );
});
