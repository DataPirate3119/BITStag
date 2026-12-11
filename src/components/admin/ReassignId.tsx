"use client";

import { useState, useTransition } from "react";
import { reassignStudentId } from "@/app/(main)/admin/admin-actions";
import styles from "@/components/linking/linking.module.css";

export function ReassignId({ userId }: { userId: string }) {
  const [sid, setSid] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await reassignStudentId(userId, sid, note);
          setMsg(r.ok ? "Student ID updated." : r.error);
          if (r.ok) setSid("");
        });
      }}
    >
      <div className="field">
        <label htmlFor="sid">Student ID</label>
        <input id="sid" className="input" value={sid} onChange={(e) => setSid(e.target.value.toUpperCase())} placeholder="2026A7PS0123P" required />
      </div>
      <div className="field">
        <label htmlFor="sid-note">Reason (goes in the audit log)</label>
        <input id="sid-note" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {msg && <p role="status">{msg}</p>}
      <button type="submit" className="btn btn-primary btn-small" disabled={pending || sid.trim().length < 5}>
        {pending ? "Saving…" : "Assign Student ID"}
      </button>
    </form>
  );
}
