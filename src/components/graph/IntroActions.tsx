"use client";

import { useState, useTransition } from "react";
import { answerIntro, cancelIntro, passIntro } from "@/app/(main)/intro-actions";
import { ReportForm } from "@/components/safety/ReportForm";

type Mode = "pass" | "answer" | "sent";

/** Buttons for one intro: pass on or decline (in between), accept or decline (final person), cancel (requester). */
export function IntroActions({ id, mode, requesterName }: { id: string; mode: Mode; requesterName: string }) {
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "That didn't work.");
    });
  if (reporting) return <ReportForm kind="intro_request" target={id} name={requesterName} onClose={() => setReporting(false)} />;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
      {mode === "pass" && (
        <>
          <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={() => run(() => passIntro(id, true))}>
            Pass it on
          </button>
          <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => passIntro(id, false))}>
            Decline
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setReporting(true)}>
            Report
          </button>
        </>
      )}
      {mode === "answer" && (
        <>
          <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={() => run(() => answerIntro(id, true))}>
            Accept and link
          </button>
          <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => answerIntro(id, false))}>
            Decline
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setReporting(true)}>
            Report
          </button>
        </>
      )}
      {mode === "sent" && (
        <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(() => cancelIntro(id))}>
          Withdraw
        </button>
      )}
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}
