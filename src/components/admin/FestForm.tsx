"use client";

import { useState, useTransition } from "react";
import { saveFest } from "@/app/(main)/admin/admin-actions";
import { festColourProblem } from "@/lib/fest";

type Initial = { starts: string; ends: string; tagline: string; banner: string; badge: string; primary: string; accent: string };

const grid = { display: "grid", gap: "var(--space-1)" } as const;

export function FestForm({ initial }: { initial: Initial }) {
  const [v, setV] = useState(initial);
  const [notify, setNotify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const set = (k: keyof Initial) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSaved(false);
    setV({ ...v, [k]: e.target.value });
  };
  const colourHint = (name: string, hex: string) => (hex ? festColourProblem(name, hex) : null);

  return (
    <form
      style={{ display: "grid", gap: "var(--space-3)", maxWidth: 560 }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveFest({ ...v, notify });
          if (r.ok) setSaved(true);
          else setError(r.error);
        });
      }}
    >
      <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
        <label style={grid}>
          Starts (campus time)
          <input className="input" type="datetime-local" value={v.starts} onChange={set("starts")} required />
        </label>
        <label style={grid}>
          Ends
          <input className="input" type="datetime-local" value={v.ends} onChange={set("ends")} required />
        </label>
      </div>
      <label style={grid}>
        Tagline (up to 120 characters)
        <input className="input" maxLength={120} value={v.tagline} onChange={set("tagline")} placeholder="Three days of music, dust and late nights" />
      </label>
      <label style={grid}>
        Banner line (up to 140 characters)
        <input className="input" maxLength={140} value={v.banner} onChange={set("banner")} placeholder="Say hi to someone new at every event" />
      </label>
      <label style={grid}>
        Badge label (up to 30 characters)
        <input className="input" maxLength={30} value={v.badge} onChange={set("badge")} placeholder="I'm here" />
      </label>
      <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
        <label style={grid}>
          Main colour
          <span style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
            <input type="color" value={v.primary || "#b8461f"} onChange={set("primary")} aria-label="Pick the main colour" />
            <input className="input" value={v.primary} onChange={set("primary")} placeholder="#b8461f" style={{ width: "9ch" }} />
          </span>
        </label>
        <label style={grid}>
          Accent colour
          <span style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
            <input type="color" value={v.accent || "#0f6767"} onChange={set("accent")} aria-label="Pick the accent colour" />
            <input className="input" value={v.accent} onChange={set("accent")} placeholder="#0f6767" style={{ width: "9ch" }} />
          </span>
        </label>
      </div>
      {[colourHint("The main colour", v.primary), colourHint("The accent colour", v.accent)].filter(Boolean).map((h) => (
        <p key={h} className="field-hint">
          {h}
        </p>
      ))}
      <p className="field-hint">
        Colours apply to the light theme only; dark mode keeps its own palette so text stays readable. Use plain words and your own
        colours: no official fest names, logos or art.
      </p>
      <label style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        Notify people who turned on fest updates (off by default for everyone)
      </label>
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          Save fest
        </button>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {saved && <p role="status">Saved. Changing the dates clears everyone&apos;s badge.</p>}
    </form>
  );
}
