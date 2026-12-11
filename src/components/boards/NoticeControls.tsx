"use client";

import { useState, useTransition } from "react";
import { deleteAnnouncement } from "@/app/(main)/boards/board-actions";
import { ReportForm } from "@/components/safety/ReportForm";

/** Report an announcement, or (coordinators) take it down. */
export function NoticeControls({ id, boardName, canDelete }: { id: string; boardName: string; canDelete: boolean }) {
  const [mode, setMode] = useState<"idle" | "report" | "delete">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (mode === "report") return <ReportForm kind="announcement" target={id} name={boardName} onClose={() => setMode("idle")} />;
  if (mode === "delete") {
    return (
      <span style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
        <span>Delete this announcement for everyone?</span>
        <button
          type="button"
          className="btn btn-primary btn-small"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await deleteAnnouncement(id);
              if (!r.ok) setError(r.error);
            })
          }
        >
          {pending ? "Deleting…" : "Delete"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("idle")}>
          Cancel
        </button>
        {error && <span className="error-text">{error}</span>}
      </span>
    );
  }
  return (
    <>
      {canDelete && (
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("delete")}>
          Delete
        </button>
      )}
      {!canDelete && (
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("report")}>
          Report
        </button>
      )}
    </>
  );
}
