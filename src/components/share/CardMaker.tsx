"use client";

import { useEffect, useRef, useState } from "react";
import { type BoardCardData, cardFile, drawCard, loadImage, type PersonCardData } from "@/lib/share-card";
import styles from "./share.module.css";

export type CardBase = Omit<PersonCardData, "photo" | "url" | "code"> | Omit<BoardCardData, "url" | "code">;

/**
 * Preview, download and share a card. The live code goes on the card only
 * after the person ticks the box and reads the warning.
 */
export function CardMaker({
  base,
  photoUrl,
  path,
  codeHash,
  getCode,
  codeLabel,
  codeWarning,
  filename,
}: {
  base: CardBase;
  photoUrl?: string | null;
  path: string;
  /** Fragment key for the code, e.g. "c" gives path#c=123456 (fragments never reach the server). */
  codeHash: string;
  getCode: (() => Promise<string | null>) | null;
  codeLabel: string;
  codeWarning: string;
  filename: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [withCode, setWithCode] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    let live = true;
    loadImage(photoUrl ?? null).then((img) => {
      if (live) setPhoto(img);
    });
    return () => {
      live = false;
    };
  }, [photoUrl]);

  useEffect(() => {
    // Feature detection has to wait for the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanShare(typeof navigator !== "undefined" && typeof navigator.canShare === "function");
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const shownCode = withCode ? code : null;
    const url = new URL(shownCode ? `${path}#${codeHash}=${shownCode}` : path, window.location.origin).toString();
    const data: PersonCardData | BoardCardData =
      base.kind === "person" ? { ...base, photo, url, code: shownCode } : { ...base, url, code: shownCode };
    void drawCard(el, data);
  }, [base, photo, path, codeHash, withCode, code]);

  async function toggleCode(on: boolean) {
    setStatus(null);
    if (!on) {
      setWithCode(false);
      return;
    }
    if (!getCode) return;
    setBusy(true);
    const c = await getCode();
    setBusy(false);
    if (!c) {
      setStatus("Couldn't get the code right now. Try again.");
      return;
    }
    setCode(c);
    setWithCode(true);
  }

  async function file() {
    const el = canvas.current;
    if (!el) return null;
    const f = await cardFile(el, filename);
    if (!f) {
      if (photo) {
        // The photo couldn't be exported from this browser; draw the card without it.
        setPhoto(null);
        setStatus("Your photo couldn't be added to the image here, so the card shows your initials. Tap again to save it.");
      } else {
        setStatus("Your browser couldn't make the image. Try another browser.");
      }
    }
    return f;
  }

  async function download() {
    const f = await file();
    if (!f) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setStatus("Image saved.");
  }

  async function share() {
    const f = await file();
    if (!f) return;
    if (!navigator.canShare?.({ files: [f] })) {
      await download();
      return;
    }
    try {
      await navigator.share({ files: [f], title: "BITStag" });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  return (
    <div className={styles.maker}>
      <canvas ref={canvas} className={styles.preview} role="img" aria-label="Preview of the card" />
      <div className={styles.controls}>
        {getCode && (
          <label className={styles.codeToggle}>
            <input type="checkbox" checked={withCode} disabled={busy} onChange={(e) => void toggleCode(e.target.checked)} />
            <span>{codeLabel}</span>
          </label>
        )}
        {withCode && (
          <p className={styles.warning} role="alert">
            {codeWarning}
          </p>
        )}
        <div className={styles.buttons}>
          {canShare && (
            <button type="button" className="btn btn-primary" onClick={() => void share()}>
              Share image
            </button>
          )}
          <button type="button" className={`btn ${canShare ? "btn-quiet" : "btn-primary"}`} onClick={() => void download()}>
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
