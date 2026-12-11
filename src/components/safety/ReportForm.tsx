"use client";

import { useState, useTransition } from "react";
import { fileReport } from "@/app/(main)/safety-actions";
import styles from "@/components/linking/linking.module.css";

const REASONS = [
  "Pretending to be someone else",
  "Harassment or bullying",
  "Spam or scam",
  "Inappropriate photo or text",
  "Something else",
];

/** Report a person (or later a message): pick a reason, add optional details. */
export function ReportForm({
  kind,
  target,
  name,
  onClose,
}: {
  kind: "user" | "message" | "profile_prompt" | "post" | "board" | "announcement" | "board_event" | "pinned_link" | "board_chat_message" | "intro_request" | "wanted_post";
  target: string;
  name: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  if (sent) {
    return (
      <div className={styles.confirm} role="status">
        <p>Thanks. The BITStag team will look at it. {name} isn&apos;t told who reported them.</p>
        <div className={styles.row}>
          <button type="button" className="btn btn-quiet btn-small" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={styles.confirm}
      aria-label={`Report ${name}`}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await fileReport({ kind, target, reason, details });
          if (r.ok) setSent(true);
          else setError(r.error);
        });
      }}
    >
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: "var(--space-2)" }}>
        <legend style={{ fontWeight: 700, marginBottom: "var(--space-2)" }}>What&apos;s wrong?</legend>
        {REASONS.map((r) => (
          <label key={r} style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
            <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} required />
            {r}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="report-details">Details (optional)</label>
        <textarea
          id="report-details"
          className="textarea"
          rows={3}
          maxLength={400}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className={styles.row}>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !reason}>
          {pending ? "Sending…" : "Send report"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
