"use client";

import { useEffect } from "react";

/** Shown when a page fails to load, instead of a blank error screen. */
export default function MainError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <section style={{ padding: "var(--space-8) 0", display: "grid", gap: "var(--space-3)" }} role="alert">
      <h1>This page didn&apos;t load</h1>
      <p>Something on our side isn&apos;t answering. Try again in a minute.</p>
      <p>
        <button type="button" className="btn btn-primary btn-small" onClick={reset}>
          Try again
        </button>
      </p>
    </section>
  );
}
