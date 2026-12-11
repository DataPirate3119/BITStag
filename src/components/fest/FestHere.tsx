"use client";

import { useState, useTransition } from "react";
import { setFestHere } from "@/app/(main)/fest-actions";
import styles from "./fest.module.css";

/** The opt-in "I'm here" badge switch. */
export function FestHere({ here, label }: { here: boolean; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className={styles.here}>
      <button
        type="button"
        className={`btn btn-small ${here ? "btn-quiet" : "btn-primary"}`}
        aria-pressed={here}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await setFestHere(!here);
            if (!r.ok) setError(r.error ?? "That didn't work.");
          })
        }
      >
        {here ? `Remove “${label}” from my profile` : `Show “${label}” on my profile`}
      </button>
      {error && <span className="error-text">{error}</span>}
    </span>
  );
}
