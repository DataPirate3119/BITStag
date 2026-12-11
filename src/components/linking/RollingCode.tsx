"use client";

import styles from "./linking.module.css";

const DIGITS = "0123456789".split("");

/** A 6-digit code whose digits roll into place, one after another, on change. */
export function RollingCode({ code, label }: { code: string; label: string }) {
  const chars = code.padEnd(6, "0").slice(0, 6).split("");
  return (
    <div className={styles.code} role="img" aria-label={`${label}: ${chars.join(" ")}`}>
      {chars.map((d, i) => (
        <span key={i} style={{ display: "contents" }}>
          {i === 3 && <span className={styles.gap} aria-hidden="true" />}
          <span className={styles.digit} aria-hidden="true">
            <span
              className={styles.reel}
              style={{ transform: `translateY(-${Number(d)}em)`, transitionDelay: `${i * 70}ms` }}
            >
              {DIGITS.map((x) => (
                <span key={x}>{x}</span>
              ))}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}
