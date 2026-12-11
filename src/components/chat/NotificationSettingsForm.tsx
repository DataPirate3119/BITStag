"use client";

import { useRef, useState, useTransition } from "react";
import { type NotificationSettings, saveNotificationSettings } from "@/app/(main)/chat-actions";
import styles from "@/components/linking/linking.module.css";

// Only switches for features that exist today; the rest keep their saved value.
const SWITCHES: { key: keyof NotificationSettings; title: string; description: string }[] = [
  { key: "messages", title: "Messages", description: "When someone you're linked with messages you." },
  { key: "new_links", title: "New links", description: "When someone links with you." },
  {
    key: "show_private_previews",
    title: "Show message text on the lock screen",
    description: "Off: the alert only says who wrote. On: it shows the start of the message.",
  },
];

/** Saves each change straight away. Quiet hours are in India time. */
export function NotificationSettingsForm({ initial }: { initial: NotificationSettings }) {
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [, start] = useTransition();

  // Last state the server accepted, and a counter so only the newest save
  // decides what the form shows after an error.
  const confirmed = useRef(initial);
  const latest = useRef(0);

  function save(next: NotificationSettings) {
    const n = ++latest.current;
    setS(next);
    setError(null);
    setSaved(false);
    start(async () => {
      const r = await saveNotificationSettings(next);
      if (r.ok) confirmed.current = next;
      if (n !== latest.current) return;
      if (r.ok) setSaved(true);
      else {
        setS(confirmed.current);
        setError(r.error ?? "Couldn't save.");
      }
    });
  }

  return (
    <div style={{ display: "grid", gap: "var(--space-2)" }}>
      {SWITCHES.map(({ key, title, description }) => (
        <div className={styles.setting} key={key}>
          <input
            id={`notif-${key}`}
            type="checkbox"
            checked={Boolean(s[key])}
            onChange={(e) => save({ ...s, [key]: e.target.checked })}
          />
          <label htmlFor={`notif-${key}`}>
            <strong>{title}</strong>
            <small>{description}</small>
          </label>
        </div>
      ))}
      <fieldset style={{ border: 0, padding: 0, margin: "var(--space-2) 0 0", display: "grid", gap: "var(--space-2)" }}>
        <legend style={{ fontWeight: 600, padding: 0 }}>Quiet hours</legend>
        <small className="field-hint">
          Nothing buzzes between these times. What arrives meanwhile comes as one summary afterwards.
        </small>
        <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center", flexWrap: "wrap" }}>
          <label>
            From{" "}
            <input
              type="time"
              className="input"
              style={{ width: "auto" }}
              value={s.quiet_start}
              onChange={(e) => e.target.value && save({ ...s, quiet_start: e.target.value })}
            />
          </label>
          <label>
            to{" "}
            <input
              type="time"
              className="input"
              style={{ width: "auto" }}
              value={s.quiet_end}
              onChange={(e) => e.target.value && save({ ...s, quiet_end: e.target.value })}
            />
          </label>
        </div>
      </fieldset>
      <p aria-live="polite" className="field-hint" style={{ margin: 0, minHeight: "1.2em" }}>
        {error ? <span className="error-text">{error}</span> : saved ? "Saved" : ""}
      </p>
    </div>
  );
}
