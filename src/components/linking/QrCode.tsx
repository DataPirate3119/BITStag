"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import styles from "./linking.module.css";

/**
 * A live QR for a link path on this site. It is drawn in the page only: there
 * is no download or share button, and long-press saving is turned off.
 */
export function QrCode({ path, label, caption }: { path: string; label: string; caption: string }) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    QRCode.toString(new URL(path, window.location.origin).toString(), {
      type: "svg",
      margin: 0,
      errorCorrectionLevel: "M",
      color: { dark: "#2a1c12", light: "#ffffff" },
    }).then((s) => {
      if (live) setSvg(s);
    });
    return () => {
      live = false;
    };
  }, [path]);

  return (
    <div className={styles.qr}>
      <div
        role="img"
        aria-label={label}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        // Output of the qrcode library from our own URL: no user HTML.
        dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
      />
      <p>{caption}</p>
    </div>
  );
}
