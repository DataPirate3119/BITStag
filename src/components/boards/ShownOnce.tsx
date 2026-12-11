"use client";

import { useState } from "react";
import styles from "./boards.module.css";

/** A secret shown once, with a copy button. */
export function ShownOnce({ value, note }: { value: string; note: string }) {
  const [copied, setCopied] = useState(false);
  const pretty = value.match(/.{1,4}/g)?.join("-") ?? value;
  return (
    <div className={styles.box} role="status">
      <div className={styles.secret}>{pretty}</div>
      <p className="field-hint">{note}</p>
      <div>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(pretty);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
