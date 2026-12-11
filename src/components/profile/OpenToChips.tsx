"use client";

import { useOptimistic, useState, useTransition } from "react";
import { toggleOpenTo } from "@/app/(main)/profile/actions";
import styles from "./profile.module.css";

export function OpenToChips({ chips, selected }: { chips: { id: string; label: string }[]; selected: string[] }) {
  const [optimistic, setOptimistic] = useOptimistic(selected);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  function toggle(id: string) {
    const on = !optimistic.includes(id);
    if (on && optimistic.length >= 5) {
      setError("Pick up to 5. Remove one to add another.");
      return;
    }
    setError(null);
    start(async () => {
      setOptimistic(on ? [...optimistic, id] : optimistic.filter((c) => c !== id));
      const res = await toggleOpenTo(id, on);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <>
      <div className={styles.chips}>
        {chips.map((c) => (
          <button key={c.id} type="button" className={styles.chip} aria-pressed={optimistic.includes(c.id)} onClick={() => toggle(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
    </>
  );
}
