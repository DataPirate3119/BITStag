"use client";

import { useEffect, useRef, useState } from "react";
import { cardFile, drawRecapCard, type RecapCardData } from "@/lib/share-card";
import styles from "@/components/share/share.module.css";

/** The recap as an image with counts only. */
export function RecapShare({ data }: { data: RecapCardData }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (canvas.current) void drawRecapCard(canvas.current, data);
  }, [data]);

  async function save(share: boolean) {
    const el = canvas.current;
    if (!el) return;
    const f = await cardFile(el, `bitstag-year-${data.year}.png`);
    if (!f) {
      setStatus("Your browser couldn't make the image. Try another browser.");
      return;
    }
    if (share && navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title: "My year in links" });
      } catch {
        // Closing the share sheet is not an error.
      }
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setStatus("Image saved.");
  }

  return (
    <div className={styles.maker}>
      <canvas ref={canvas} className={styles.preview} role="img" aria-label="Your year in links as an image" />
      <div className={styles.controls}>
        <p className="field-hint" style={{ margin: 0 }}>
          The image shows only your counts. Nobody else&apos;s name or photo is on it.
        </p>
        <div className={styles.buttons}>
          <button type="button" className="btn btn-primary" onClick={() => void save(true)}>
            Share image
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => void save(false)}>
            Download image
          </button>
        </div>
        {status && (
          <p className="field-hint" role="status">
            {status}
          </p>
        )}
      </div>
    </div>
  );
}
