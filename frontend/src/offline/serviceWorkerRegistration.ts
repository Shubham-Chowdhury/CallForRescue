export const OFFLINE_SHELL_CACHE_PREFIX = "tts-v3-shell-";
export const OFFLINE_SHELL_CACHE_NAME = "tts-v3-shell-v3";

export interface OfflineShellReadiness {
  ready: boolean;
  isProductionBuild: boolean;
  hasController: boolean;
  cacheName: string | null;
  cachedAssets: string[];
  missingAssets: string[];
  reason: string;
}

export function isProductionOfflineSupported(): boolean {
  return import.meta.env.PROD === true;
}

/**
 * Unregisters stale CallForRescue service workers and deletes CallForRescue
 * shell caches in unsupported dev environments (e.g. Vite dev port 5173)
 * without clearing IndexedDB approved plans, village packs, or field queues.
 */
export async function cleanupUnsupportedDevServiceWorkers(): Promise<{
  unregisteredCount: number;
  deletedCaches: string[];
}> {
  let unregisteredCount = 0;
  const deletedCaches: string[] = [];

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        const scriptUrl =
          reg.active?.scriptURL ??
          reg.waiting?.scriptURL ??
          reg.installing?.scriptURL ??
          "";
        if (scriptUrl.endsWith("/sw.js") || scriptUrl.includes("/sw.js?")) {
          const ok = await reg.unregister();
          if (ok) unregisteredCount += 1;
        }
      }
    } catch {
      // Ignore cleanup errors when Service Worker API is restricted.
    }
  }

  if (typeof caches !== "undefined") {
    try {
      const keys = await caches.keys();
      for (const key of keys) {
        if (key.startsWith(OFFLINE_SHELL_CACHE_PREFIX)) {
          const deleted = await caches.delete(key);
          if (deleted) deletedCaches.push(key);
        }
      }
    } catch {
      // Ignore Cache Storage access errors in restricted contexts.
    }
  }

  return { unregisteredCount, deletedCaches };
}

export async function registerPwaServiceWorker(): Promise<{
  registered: boolean;
  reason?: string;
}> {
  if (!isProductionOfflineSupported()) {
    await cleanupUnsupportedDevServiceWorkers();
    return {
      registered: false,
      reason:
        "Vite dev server is not a supported offline PWA environment; production build (`vite preview` / static dist) required.",
    };
  }
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { registered: false, reason: "Service Worker API unavailable." };
  }
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return { registered: true };
  } catch (error: unknown) {
    return {
      registered: false,
      reason:
        error instanceof Error
          ? error.message
          : "Service Worker registration failed.",
    };
  }
}

function collectDomRequiredAssets(): string[] {
  const required = new Set<string>(["/index.html", "/manifest.webmanifest"]);
  if (typeof document !== "undefined" && typeof window !== "undefined") {
    const origin = window.location.origin;
    const elements = document.querySelectorAll(
      'script[src*="/assets/"], link[rel="stylesheet"][href*="/assets/"]'
    );
    for (const el of Array.from(elements)) {
      const rawUrl =
        el instanceof HTMLScriptElement
          ? el.src
          : el instanceof HTMLLinkElement
            ? el.href
            : "";
      if (!rawUrl) continue;
      try {
        const parsed = new URL(rawUrl, origin);
        if (
          parsed.origin === origin &&
          parsed.pathname.startsWith("/assets/")
        ) {
          required.add(parsed.pathname);
        }
      } catch {
        // Ignore malformed asset URLs.
      }
    }
  }
  return Array.from(required).sort();
}

export async function verifyOfflineShellReadiness(): Promise<OfflineShellReadiness> {
  if (!isProductionOfflineSupported()) {
    return {
      ready: false,
      isProductionBuild: false,
      hasController: false,
      cacheName: null,
      cachedAssets: [],
      missingAssets: ["production-build-required"],
      reason:
        "Offline reload unavailable in Vite dev server (e.g. port 5173). Build and serve production assets (e.g. port 4173) for offline PWA support.",
    };
  }

  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return {
      ready: false,
      isProductionBuild: true,
      hasController: false,
      cacheName: null,
      cachedAssets: [],
      missingAssets: ["service-worker-api"],
      reason: "Browser Service Worker API is unavailable.",
    };
  }

  let hasController = Boolean(navigator.serviceWorker.controller);
  if (!hasController) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      hasController =
        Boolean(navigator.serviceWorker.controller) ||
        Boolean(registration?.active);
    } catch {
      hasController = false;
    }
  }

  // Re-check controller specifically (controlled page ensures reload interception).
  const isControlled = Boolean(navigator.serviceWorker.controller);

  const requiredAssets = new Set<string>(collectDomRequiredAssets());
  if (typeof caches === "undefined") {
    return {
      ready: false,
      isProductionBuild: true,
      hasController: isControlled,
      cacheName: null,
      cachedAssets: [],
      missingAssets: Array.from(requiredAssets),
      reason: "Cache Storage API is unavailable.",
    };
  }

  try {
    const cacheKeys = await caches.keys();
    const targetCacheName =
      cacheKeys.find((key) => key === OFFLINE_SHELL_CACHE_NAME) ??
      cacheKeys.find((key) => key.startsWith(OFFLINE_SHELL_CACHE_PREFIX)) ??
      null;

    if (!targetCacheName) {
      return {
        ready: false,
        isProductionBuild: true,
        hasController: isControlled,
        cacheName: null,
        cachedAssets: [],
        missingAssets: Array.from(requiredAssets),
        reason: "Production offline application shell cache has not been populated yet.",
      };
    }

    const shellCache = await caches.open(targetCacheName);

    // When online, include /precache-manifest.json entries without triggering an offline 503 fetch.
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      try {
        const manifestResp = await fetch("/precache-manifest.json", {
          cache: "no-store",
        });
        if (manifestResp.ok) {
          const manifest = (await manifestResp.json()) as { assets?: unknown };
          if (Array.isArray(manifest.assets)) {
            for (const item of manifest.assets) {
              if (
                typeof item === "string" &&
                (item === "/index.html" ||
                  item === "/manifest.webmanifest" ||
                  item.startsWith("/assets/") ||
                  item.startsWith("/fonts/"))
              ) {
                requiredAssets.add(item);
              }
            }
          }
        }
      } catch {
        // Offline or manifest fetch skipped; rely on DOM assets and Cache Storage keys.
      }
    }

    const cachedAssets: string[] = [];
    const missingAssets: string[] = [];
    for (const assetPath of requiredAssets) {
      const match = await shellCache.match(assetPath, { ignoreVary: true });
      if (match && match.ok) {
        cachedAssets.push(assetPath);
      } else {
        missingAssets.push(assetPath);
      }
    }

    const hasAssetBundle = cachedAssets.some((a) => a.startsWith("/assets/"));
    if (!hasAssetBundle && missingAssets.length === 0) {
      missingAssets.push("/assets/*");
    }

    const ready =
      isControlled &&
      missingAssets.length === 0 &&
      cachedAssets.includes("/index.html") &&
      hasAssetBundle;

    let reason = "Production offline shell, controlling service worker, and bundle assets verified.";
    if (!isControlled) {
      reason =
        hasController
          ? "Service worker active but not yet controlling this page; reload once online or wait for clients.claim()."
          : "No active controlling service worker for this origin.";
    } else if (missingAssets.length > 0) {
      reason = `Essential offline assets missing from ${targetCacheName}: ${missingAssets.join(", ")}.`;
    }

    return {
      ready,
      isProductionBuild: true,
      hasController: isControlled,
      cacheName: targetCacheName,
      cachedAssets: cachedAssets.sort(),
      missingAssets: missingAssets.sort(),
      reason,
    };
  } catch (error: unknown) {
    return {
      ready: false,
      isProductionBuild: true,
      hasController: isControlled,
      cacheName: null,
      cachedAssets: [],
      missingAssets: Array.from(requiredAssets),
      reason:
        error instanceof Error
          ? error.message
          : "Failed to verify Cache Storage offline readiness.",
    };
  }
}
