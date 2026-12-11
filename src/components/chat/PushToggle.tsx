"use client";

import { useEffect, useState } from "react";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

function b64ToBytes(b64: string) {
  const s = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(s);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** Releases this browser's push subscription (used before signing out). */
export async function releasePush() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await createClient().rpc("push_unsubscribe", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch {
    // Signing out still goes ahead.
  }
}

/** Turns phone notifications on or off for this device (one Web Push subscription per browser). */
export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      // On a shared browser the subscription may belong to someone else.
      const { data: mine } = sub
        ? await createClient().rpc("push_subscription_mine", { p_endpoint: sub.endpoint })
        : { data: false };
      setState(mine ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "off");
        return;
      }
      const res = await fetch(`${publicEnv.supabaseUrl()}/functions/v1/send-push`);
      const { publicKey } = (await res.json()) as { publicKey?: string };
      if (!publicKey) throw new Error("no key");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const { error: e } = await createClient().rpc("push_subscribe", {
        p_endpoint: json.endpoint,
        p_p256dh: json.keys.p256dh,
        p_auth: json.keys.auth,
      });
      if (e) throw e;
      setState("on");
    } catch {
      setError("Couldn't turn on notifications on this device. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await createClient().rpc("push_unsubscribe", { p_endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState("off");
    } catch {
      setError("Couldn't turn them off. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "var(--space-2)" }}>
      {state === "loading" && <p className="field-hint">Checking this device…</p>}
      {state === "unsupported" && (
        <p className="field-hint">This browser can&apos;t show notifications. You&apos;ll still see everything under the bell.</p>
      )}
      {state === "ios-install" && (
        <p className="field-hint">
          On iPhone and iPad, notifications work once BITStag is on your home screen: tap Share, then Add to Home Screen,
          and open BITStag from there.
        </p>
      )}
      {state === "denied" && (
        <p className="field-hint">
          Notifications are blocked for BITStag in this browser. Allow them in the browser&apos;s site settings, then come back.
        </p>
      )}
      {state === "off" && (
        <div>
          <button type="button" className="btn btn-primary btn-small" onClick={turnOn} disabled={busy}>
            {busy ? "Turning on…" : "Turn on notifications on this device"}
          </button>
        </div>
      )}
      {state === "on" && (
        <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center", flexWrap: "wrap" }}>
          <span>Notifications are on for this device.</span>
          <button type="button" className="btn btn-quiet btn-small" onClick={turnOff} disabled={busy}>
            Turn off
          </button>
        </div>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--color-danger)", margin: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
