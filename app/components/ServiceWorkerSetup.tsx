"use client";

import { useEffect } from "react";

/** Registers public/sw.js, whose only job is the "no internet" screen, and removes any other worker left from the past. */
export function ServiceWorkerSetup() {
  useEffect(() => {
    // Not in development, and not inside another site's page (the embedded player).
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || window.top !== window.self) return;

    async function setUp() {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const registration of registrations) {
        const worker = registration.active ?? registration.waiting ?? registration.installing;
        if (!worker || new URL(worker.scriptURL).pathname !== "/sw.js") await registration.unregister();
      }
      await navigator.serviceWorker.register("/sw.js");
    }

    // Private windows and strict browser settings refuse workers: the site works the same without the screen.
    void setUp().catch(() => undefined);
  }, []);

  return null;
}
