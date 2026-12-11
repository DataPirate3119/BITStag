"use client";

import { useState, useTransition } from "react";
import { setRsvp } from "@/app/(main)/boards/board-actions";
import type { RsvpStatus } from "@/lib/boards";
import styles from "./boards.module.css";

const OPTIONS: [RsvpStatus, string][] = [
  ["going", "Going"],
  ["maybe", "Maybe"],
  ["not_going", "Not going"],
];

export function RsvpButtons({ event, current, full }: { event: string; current: RsvpStatus | null; full: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <div className={styles.rsvp} role="group" aria-label="Your answer">
        {OPTIONS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            className="btn btn-quiet btn-small"
            aria-pressed={current === v}
            disabled={pending || (v === "going" && full && current !== "going")}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await setRsvp(event, current === v ? null : v);
                if (!r.ok) setError(r.error);
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {full && current !== "going" && <p className="field-hint">This event is full.</p>}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
