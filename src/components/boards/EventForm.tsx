"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createEvent, updateEvent } from "@/app/(main)/boards/board-actions";
import { isoToIstLocal } from "@/lib/boards";
import styles from "./boards.module.css";

type Place = { id: string; name: string };
type Initial = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  place_id: string | null;
  place_text: string | null;
  capacity: number | null;
};

/** Create an event (board given) or edit one (initial given). Times are campus time. */
export function EventForm({ board, initial, places, onDone }: { board?: string; initial?: Initial; places: Place[]; onDone?: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [startsAt, setStartsAt] = useState(initial ? isoToIstLocal(initial.starts_at) : "");
  const [endsAt, setEndsAt] = useState(initial ? isoToIstLocal(initial.ends_at) : "");
  const [placeId, setPlaceId] = useState(initial?.place_id ?? (initial?.place_text ? "__other" : ""));
  const [placeText, setPlaceText] = useState(initial?.place_text ?? "");
  const [capacity, setCapacity] = useState(initial?.capacity ? String(initial.capacity) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const prefix = initial ? `ev-${initial.id}` : "ev-new";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const input = {
      title,
      description,
      starts_at: startsAt,
      ends_at: endsAt,
      place_id: placeId && placeId !== "__other" ? placeId : null,
      place_text: placeId === "__other" ? placeText : "",
      capacity: capacity ? Number(capacity) : null,
    };
    start(async () => {
      if (initial) {
        const r = await updateEvent(initial.id, input);
        if (!r.ok) return setError(r.error);
        onDone?.();
      } else if (board) {
        const r = await createEvent(board, input);
        if (!r.ok) return setError(r.error);
        router.push(`/events/${r.data}`);
      }
    });
  }

  return (
    <form className={styles.box} onSubmit={submit} style={{ maxWidth: 620 }}>
      <label htmlFor={`${prefix}-title`} style={{ fontWeight: 600 }}>
        Title
      </label>
      <input id={`${prefix}-title`} className="input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Open jam night" />
      <label htmlFor={`${prefix}-desc`} style={{ fontWeight: 600 }}>
        Description (optional)
      </label>
      <textarea id={`${prefix}-desc`} className="textarea" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div style={{ display: "grid", gap: "var(--space-2)" }}>
          <label htmlFor={`${prefix}-start`} style={{ fontWeight: 600 }}>
            Starts
          </label>
          <input id={`${prefix}-start`} type="datetime-local" className="input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </div>
        <div style={{ display: "grid", gap: "var(--space-2)" }}>
          <label htmlFor={`${prefix}-end`} style={{ fontWeight: 600 }}>
            Ends
          </label>
          <input id={`${prefix}-end`} type="datetime-local" className="input" value={endsAt} min={startsAt || undefined} onChange={(e) => setEndsAt(e.target.value)} />
        </div>
      </div>
      <span className="field-hint">Times are in India time.</span>
      <label htmlFor={`${prefix}-place`} style={{ fontWeight: 600 }}>
        Place
      </label>
      <select id={`${prefix}-place`} className="input" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
        <option value="">Pick a place</option>
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value="__other">Somewhere else…</option>
      </select>
      {placeId === "__other" && (
        <input className="input" aria-label="Place name" maxLength={100} value={placeText} onChange={(e) => setPlaceText(e.target.value)} placeholder="LTC 5104" />
      )}
      <label htmlFor={`${prefix}-cap`} style={{ fontWeight: 600 }}>
        Capacity (optional)
      </label>
      <input
        id={`${prefix}-cap`}
        className="input"
        type="number"
        inputMode="numeric"
        min={1}
        value={capacity}
        onChange={(e) => setCapacity(e.target.value)}
        style={{ maxWidth: 160 }}
      />
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions} style={{ margin: 0 }}>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !title.trim() || !startsAt || !endsAt}>
          {pending ? "Saving…" : initial ? "Save changes" : "Create event"}
        </button>
        {onDone && (
          <button type="button" className="btn btn-quiet btn-small" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
      {initial && <p className="field-hint">People who said going or maybe are told when the time or place changes.</p>}
    </form>
  );
}
