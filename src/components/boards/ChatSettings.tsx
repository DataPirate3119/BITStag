"use client";

import { useState, useTransition } from "react";
import { setBoardChatNotify, setBoardChatSettings, unmuteBoardMember } from "@/app/(main)/boards/board-actions";
import { AdminButton } from "@/components/admin/AdminButton";
import { SLOW_MODE_CHOICES } from "@/lib/boards";
import styles from "./boards.module.css";

export function ChatNotifyToggle({ board, on }: { board: string; on: boolean }) {
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <label style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
      <input
        type="checkbox"
        checked={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setError(null);
            const r = await setBoardChatNotify(board, next);
            if (r.ok) setValue(next);
            else setError(r.error);
          });
        }}
      />
      Notify me about new messages on this board
      {error && <span className="error-text"> {error}</span>}
    </label>
  );
}

export function ChatModeration({
  board,
  slow,
  announcementOnly,
  mutes,
}: {
  board: string;
  slow: number;
  announcementOnly: boolean;
  mutes: { id: string; name: string; until: string }[];
}) {
  const [s, setS] = useState(slow);
  const [a, setA] = useState(announcementOnly);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (nextS: number, nextA: boolean) =>
    start(async () => {
      setMsg(null);
      const r = await setBoardChatSettings(board, nextS, nextA);
      if (r.ok) {
        setS(nextS);
        setA(nextA);
        setMsg("Saved.");
      } else setMsg(r.error);
    });
  return (
    <details className={styles.disclose}>
      <summary>Chat settings for coordinators</summary>
      <div className={styles.box}>
        <label htmlFor="slow" style={{ fontWeight: 600 }}>
          Slow mode for members
        </label>
        <select id="slow" className="input" value={s} disabled={pending} onChange={(e) => save(Number(e.target.value), a)}>
          {SLOW_MODE_CHOICES.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        <label style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <input type="checkbox" checked={a} disabled={pending} onChange={(e) => save(s, e.target.checked)} />
          Only coordinators can post in General
        </label>
        {msg && <p role="status">{msg}</p>}
        <div>
          <div style={{ fontWeight: 600 }}>Muted members</div>
          {mutes.length === 0 ? (
            <p className="field-hint">Nobody is muted. Use More on a message to mute its author.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "var(--space-2)" }}>
              {mutes.map((m) => (
                <li key={m.id} style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
                  {m.name}
                  <span className="field-hint">
                    until {new Date(m.until).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                  </span>
                  <AdminButton label="Unmute" run={() => unmuteBoardMember(board, m.id)} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="field-hint">Deleting messages and muting are recorded in the board&apos;s audit log.</p>
      </div>
    </details>
  );
}
