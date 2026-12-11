"use client";

import jsQR from "jsqr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { parseScannedQr } from "@/lib/linking";
import styles from "./linking.module.css";

type State = "starting" | "scanning" | "denied" | "unsupported" | "unknown-qr";

/**
 * Camera QR scanner. Frames are read in the browser only (nothing is
 * uploaded). A BITStag or Wingtag QR opens the matching page, where the
 * person still has to tap Link or Join.
 */
export function QrScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("starting");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia || !ctx) {
        setState("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch {
        setState("denied");
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      setState("scanning");
      tick();
    }

    function tick() {
      if (stopped) return;
      const v = video.current;
      if (v && ctx && v.readyState >= 2 && v.videoWidth > 0) {
        // Scan a downscaled frame: fast enough on mid-range phones.
        const scale = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (hit?.data) {
          const parsed = parseScannedQr(hit.data);
          if (parsed) {
            stopped = true;
            stream?.getTracks().forEach((t) => t.stop());
            router.push(parsed.path);
            return;
          }
          setState("unknown-qr");
        }
      }
      timer = window.setTimeout(tick, 120);
    }

    start();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [router]);

  if (state === "denied" || state === "unsupported") {
    return (
      <div className={styles.confirm} role="alert">
        <p>
          {state === "denied"
            ? "BITStag needs the camera to scan. Allow camera access for this site in your browser settings, then reload."
            : "This browser can't use the camera here."}
        </p>
        <p>
          You can still link: find them in <Link href="/search">Search</Link> and enter the code on their screen.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className={styles.scanner}>
        <video ref={video} muted playsInline aria-label="Camera view" />
      </div>
      <p className="field-hint" role="status" style={{ textAlign: "center" }}>
        {state === "starting"
          ? "Starting the camera…"
          : state === "unknown-qr"
            ? "That QR isn't a BITStag or Wingtag code. Try theirs on My BITStag."
            : "Point at a BITStag or Wingtag QR."}
      </p>
    </>
  );
}
