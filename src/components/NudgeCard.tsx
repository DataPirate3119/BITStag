"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { dismissNudge } from "@/app/(main)/profile/actions";
import { NUDGE_COPY } from "@/lib/profile-fields";
import styles from "./NudgeCard.module.css";

export function NudgeCard({ nudgeKey }: { nudgeKey: string }) {
  const copy = NUDGE_COPY[nudgeKey];
  const [hidden, setHidden] = useState(false);
  const [, start] = useTransition();
  if (!copy || hidden) return null;
  return (
    <aside className={styles.card} aria-label="Suggestion">
      <div>
        <h2 className={styles.title}>{copy.title}</h2>
        <p>{copy.body}</p>
      </div>
      <div className={styles.actions}>
        <Link className="btn btn-primary btn-small" href={copy.href}>
          Add it
        </Link>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={() => {
            setHidden(true);
            start(async () => void (await dismissNudge(nudgeKey)));
          }}
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}
