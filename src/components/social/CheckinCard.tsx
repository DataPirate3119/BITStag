"use client";

import { useState, useTransition } from "react";
import { checkIn, clearCheckin } from "@/app/(main)/social-actions";
import { type CampusPlace, type MyCheckin, untilIst } from "@/lib/social";

/** Say where you are on campus for 2 hours. Only people you're linked with see it. */
export function CheckinCard({ places, mine }: { places: CampusPlace[]; mine: MyCheckin }) {
  const [place, setPlace] = useState(mine?.place_id ?? "");
  const [open, setOpen] = useState(mine?.open_to_meet ?? false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "That didn't work.");
    });
  const here = mine ? places.find((p) => p.id === mine.place_id)?.name : null;

  return (
    <form
      style={{ display: "grid", gap: "var(--space-2)", maxWidth: 520 }}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => checkIn(place, open));
      }}
    >
      {mine ? (
        <p style={{ margin: 0 }} role="status">
          You&apos;re checked in at <strong>{here ?? "a campus spot"}</strong>
          {mine.open_to_meet ? " and open to meet" : ""} until {untilIst(mine.expires_at)}.
        </p>
      ) : (
        <p className="field-hint" style={{ margin: 0 }}>
          Let the people you&apos;re linked with know where you are for the next 2 hours. Nobody else sees it, and it isn&apos;t kept
          afterwards.
        </p>
      )}
      <label htmlFor="checkin-place" style={{ fontWeight: 600 }}>
        Where are you?
      </label>
      <select id="checkin-place" className="input" value={place} onChange={(e) => setPlace(e.target.value)} required>
        <option value="" disabled>
          Pick a place
        </option>
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <label style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
        Open to meet (linked people who turned on check-in alerts get a nudge)
      </label>
      <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !place}>
          {mine ? "Update check-in" : "Check in"}
        </button>
        {mine && (
          <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => run(clearCheckin)}>
            Check out
          </button>
        )}
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
