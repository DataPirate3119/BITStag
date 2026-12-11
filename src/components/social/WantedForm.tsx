"use client";

import { useState, useTransition } from "react";
import { postWanted } from "@/app/(main)/social-actions";
import { WANTED_CATEGORIES } from "@/lib/social";

export function WantedForm() {
  const [category, setCategory] = useState<string>("sports");
  const [body, setBody] = useState("");
  const [hours, setHours] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      style={{ display: "grid", gap: "var(--space-2)", maxWidth: 520 }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await postWanted({ category, body, hours });
          if (r.ok) setBody("");
          else setError(r.error);
        });
      }}
    >
      <label htmlFor="wanted-body" style={{ fontWeight: 600 }}>
        What are you looking for?
      </label>
      <textarea
        id="wanted-body"
        className="textarea"
        rows={2}
        maxLength={140}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Need a fourth for badminton at 6"
        required
      />
      <span className="field-hint">{body.length}/140. Anyone on campus can see it until it ends.</span>
      <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap", alignItems: "end" }}>
        <label style={{ display: "grid", gap: "var(--space-1)" }}>
          Category
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {WANTED_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: "var(--space-1)" }}>
          Ends after
          <select className="input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            <option value={2}>2 hours</option>
            <option value={24}>24 hours</option>
          </select>
        </label>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !body.trim()}>
          Post
        </button>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
