"use client";

import { useOptimistic, useTransition } from "react";
import { setVisibility } from "@/app/(main)/profile/actions";
import type { VisibilityField } from "@/lib/profile-fields";
import styles from "./profile.module.css";

/** Two-way switch: Everyone on campus, or only people you've linked with. */
export function VisibilityToggle({ field, value, label }: { field: VisibilityField; value: "public" | "linked"; label: string }) {
  const [optimistic, setOptimistic] = useOptimistic(value);
  const [, start] = useTransition();

  function choose(next: "public" | "linked") {
    if (next === optimistic) return;
    start(async () => {
      setOptimistic(next);
      await setVisibility(field, next);
    });
  }

  return (
    <div className={styles.vis} role="radiogroup" aria-label={`Who can see your ${label}`}>
      {(["public", "linked"] as const).map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={optimistic === v}
          className={styles.visOption}
          onClick={() => choose(v)}
        >
          {v === "public" ? "Everyone" : "Linked only"}
        </button>
      ))}
    </div>
  );
}
