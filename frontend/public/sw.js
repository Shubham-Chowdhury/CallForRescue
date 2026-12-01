const CACHE_PREFIX = "tts-v3-shell-";
const CACHE_NAME = "tts-v3-shell-v3";
const ALLOWLISTED_EXACT_SHELL_PATHS = new Set([
  "/",
  "/index.html",
  "/manifest.webmanifest",
]);

function isAllowlistedStaticShellRequest(url, request) {
  if (request.method !== "GET") return false;
  if (url.origin !== self.location.origin) return false;
  if (
    url.pathname.startsWith("/api/") ||
    request.headers.has("Authorization") ||
    request.headers.has("X-Official-Token") ||
    url.pathname.includes("household")
  ) {
    return false;
  }
  return (
    ALLOWLISTED_EXACT_SHELL_PATHS.has(url.pathname) ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/fonts/")
  );
}

async function fetchAndStoreStaticAsset(cache, assetPath) {
  const isCorsBundleAsset = assetPath.startsWith("/assets/");
  const req = new Request(assetPath, {
    method: "GET",
    mode: isCorsBundleAsset ? "cors" : "same-origin",
    credentials: "same-origin",
    cache: "reload",
  });
  const response = await fetch(req);
  if (!response.ok || response.headers.has("Set-Cookie")) {
    throw new Error(
      `Failed to precache essential static asset '${assetPath}' (HTTP ${response.status}).`
    );
  }
  await cache.put(req, response);
}

async function precacheBuildAssets(cache) {
  const manifestResp = await fetch("/precache-manifest.json", {
    cache: "no-store",
  });
  if (!manifestResp.ok) {
    throw new Error(
      `Precache manifest unavailable (HTTP ${manifestResp.status}).`
    );
  }
  const manifest = await manifestResp.json();
  if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    throw new Error("Precache manifest contains zero assets.");
  }
  const essentialAssets = manifest.assets.filter(
    (assetPath) =>
      typeof assetPath === "string" &&
      (ALLOWLISTED_EXACT_SHELL_PATHS.has(assetPath) ||
        assetPath.startsWith("/assets/") ||
        assetPath.startsWith("/fonts/"))
  );
  if (
    !essentialAssets.includes("/index.html") ||
    !essentialAssets.some((assetPath) => assetPath.startsWith("/assets/"))
  ) {
    throw new Error(
      "Precache manifest is missing essential index.html or /assets/ bundles."
    );
  }

  await Promise.all(
    essentialAssets.map((assetPath) => fetchAndStoreStaticAsset(cache, assetPath))
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => precacheBuildAssets(cache))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME
            )
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never intercept or cache non-GET requests, API traffic, authenticated calls,
  // cross-origin requests, or sensitive household paths.
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    request.headers.has("Authorization") ||
    request.headers.has("X-Official-Token") ||
    url.pathname.includes("household")
  ) {
    return;
  }

  const allowlistedShell = isAllowlistedStaticShellRequest(url, request);

  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (
          allowlistedShell &&
          networkResponse.ok &&
          !networkResponse.headers.has("Set-Cookie")
        ) {
          const clone = networkResponse.clone();
          void caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, clone));
        }
        return networkResponse;
      })
      .catch(async () => {
        if (allowlistedShell) {
          const shellCache = await caches.open(CACHE_NAME);
          const cached = await shellCache.match(request, { ignoreVary: true });
          if (cached) return cached;
        }
        if (request.mode === "navigate") {
          const shellCache = await caches.open(CACHE_NAME);
          const shell = await shellCache.match("/index.html", {
            ignoreVary: true,
          });
          if (shell) return shell;
        }
        return new Response("Offline application shell unavailable", {
          status: 503,
        });
      })
  );
});
