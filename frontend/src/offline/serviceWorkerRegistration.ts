export async function registerPwaServiceWorker(): Promise<{
  registered: boolean;
  reason?: string;
}> {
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
