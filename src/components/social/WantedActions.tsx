"use client";

import { useState, useTransition } from "react";
import { decideWantedInterest, deleteWanted, setWantedInterest } from "@/app/(main)/social-actions";
import { ReportForm } from "@/components/safety/ReportForm";

type Run = (fn: () => Promise<{ ok: boolean; error?: string }>) => void;

function useRun(): [Run, boolean, string | null] {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run: Run = (fn) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "That didn't work.");
    });
  return [run, pending, error];
}

const row = { display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" } as const;

/** Buttons under someone else's post: interested / withdraw, report. */
export function WantedViewerActions({ post, interest, authorName }: { post: string; interest: string | null; authorName: string }) {
  const [run, pending, error] = useRun();
  const [reporting, setReporting] = useState(false);
  if (reporting) return <ReportForm kind="wanted_post" target={post} name={authorName} onClose={() => setReporting(false)} />;
  return (
    <div style={row}>
      {interest === null && (
        <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={() => run(() => setWantedInterest(post, true))}>
          I&apos;m interested
        </button>
      )}
      {interest === "pending" && (
        <>
          <span className="field-hint">You said you&apos;re interested.</span>
          <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => setWantedInterest(post, false))}>
            Withdraw
          </button>
        </>
      )}
      {interest === "accepted" && <span className="field-hint">Accepted. You&apos;re linked now.</span>}
      {interest === "declined" && <span className="field-hint">Not this time.</span>}
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setReporting(true)}>
        Report
      </button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

/** The poster's remove button. */
export function WantedRemove({ post }: { post: string }) {
  const [run, pending, error] = useRun();
  return (
    <div style={row}>
      <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => deleteWanted(post))}>
        Remove post
      </button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

/** Accept (link) or decline one interested person. */
export function WantedDecide({ post, user }: { post: string; user: string }) {
  const [run, pending, error] = useRun();
  return (
    <div style={row}>
      <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={() => run(() => decideWantedInterest(post, user, true))}>
        Accept and link
      </button>
      <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => decideWantedInterest(post, user, false))}>
        Decline
      </button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}
