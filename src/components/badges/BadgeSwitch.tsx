"use client";

import { useState, useTransition } from "react";
import { setBadgeShown } from "@/app/(main)/badge-actions";

export function BadgeSwitch({ id, name, shown }: { id: string; name: string; shown: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span style={{ display: "inline-flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
      <label style={{ display: "inline-flex", gap: "var(--space-2)", alignItems: "center" }}>
        <input
          type="checkbox"
          checked={shown}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            start(async () => {
              setError(null);
              const r = await setBadgeShown(id, next);
              if (!r.ok) setError(r.error ?? "That didn't work.");
            });
          }}
          aria-label={`Show ${name} on my profile`}
        />
        Show on my profile
      </label>
      {error && <span className="error-text">{error}</span>}
    </span>
  );
}
