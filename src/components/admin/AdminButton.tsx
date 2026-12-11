"use client";

import { useState, useTransition } from "react";

/**
 * One admin action. Destructive ones ask for a second tap and an optional
 * note, which goes into the audit log.
 */
export function AdminButton({
  label,
  confirmLabel,
  run,
  withNote = false,
  danger = false,
}: {
  label: string;
  confirmLabel?: string;
  run: (note?: string) => Promise<{ ok: boolean; error?: string }>;
  withNote?: boolean;
  danger?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      const r = await run(text || undefined);
      if (!r.ok) setError(r.error ?? "That didn't work.");
      else setAsking(false);
    });

  if (!confirmLabel) {
    return (
      <span>
        <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={go}>
          {pending ? "Working…" : label}
        </button>
        {error && <span className="error-text"> {error}</span>}
      </span>
    );
  }
  if (!asking) {
    return (
      <button
        type="button"
        className="btn btn-quiet btn-small"
        style={danger ? { color: "var(--color-danger)" } : undefined}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span style={{ display: "inline-grid", gap: "var(--space-2)" }}>
      {withNote && (
        <input
          className="input"
          placeholder="Note for the audit log (optional)"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Note for the audit log"
        />
      )}
      <span style={{ display: "flex", gap: "var(--space-2)" }}>
        <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={go}>
          {pending ? "Working…" : confirmLabel}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setAsking(false)}>
          Cancel
        </button>
      </span>
      {error && <span className="error-text">{error}</span>}
    </span>
  );
}
