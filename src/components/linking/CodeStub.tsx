"use client";

import { useState, useTransition } from "react";
import { rotateMyCode, rotateWingtag } from "@/app/(main)/link-actions";
import { personQrPath, wingQrPath } from "@/lib/linking";
import { QrCode } from "./QrCode";
import { RollingCode } from "./RollingCode";
import styles from "./linking.module.css";

type Props = {
  kind: "person" | "wing";
  id: string;
  initialCode: string;
  label: string;
  hint: string;
  qrCaption: string;
};

/** The code and its QR on one stub, with a refresh button. */
export function CodeStub({ kind, id, initialCode, label, hint, qrCaption }: Props) {
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  function refreshCode() {
    setError(null);
    setDone(false);
    start(async () => {
      const r = kind === "person" ? await rotateMyCode() : await rotateWingtag();
      if (r.ok) {
        setCode(r.code);
        setDone(true);
      } else setError(r.error);
    });
  }

  return (
    <section className={styles.stub} aria-label={label}>
      <p className={styles.stubLabel}>{label}</p>
      <RollingCode code={code} label={label} />
      <div className={styles.stubActions}>
        <button type="button" className="btn btn-quiet btn-small" onClick={refreshCode} disabled={pending}>
          {pending ? "Refreshing…" : "Refresh code"}
        </button>
        <span className="field-hint" role="status">
          {error ? <span className="error-text">{error}</span> : done ? "New code ready. Old one no longer works." : hint}
        </span>
      </div>
      <div className={styles.perforation} aria-hidden="true" />
      <QrCode
        path={kind === "person" ? personQrPath(id, code) : wingQrPath(id, code)}
        label={`QR code for ${label.toLowerCase()}`}
        caption={qrCaption}
      />
    </section>
  );
}
