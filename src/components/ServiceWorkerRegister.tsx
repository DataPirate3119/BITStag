"use client";

import { useEffect } from "react";

/** Registers /sw.js (offline shell). Skipped in development so hot reload is not cached. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Registration failure only costs offline support; the app still works.
    });
  }, []);
  return null;
}
