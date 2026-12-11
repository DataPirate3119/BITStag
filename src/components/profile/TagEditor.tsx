"use client";

import { useState, useTransition } from "react";
import { addTag, removeTag } from "@/app/(main)/profile/actions";
import styles from "./profile.module.css";

export function TagEditor({ kind, tags, placeholder }: {
  kind: "hobby" | "sport";
  tags: { id: string; tag: string }[];
  placeholder: string;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function add(e: React.FormEvent) {
    e.preventDefault();
    const tag = value.trim();
    if (!tag) return;
    start(async () => {
      const res = await addTag(kind, tag);
      if (res.ok) {
        setValue("");
        setError(null);
      } else setError(res.error);
    });
  }

  return (
    <div className={styles.row}>
      {tags.length > 0 && (
        <ul className={styles.chips} style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {tags.map((t) => (
            <li key={t.id} className={styles.chip}>
              {t.tag}
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={`Remove ${t.tag}`}
                onClick={() => start(async () => void (await removeTag(t.id)))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className={styles.inline}>
        <label htmlFor={`add-${kind}`} className="visually-hidden">Add a {kind}</label>
        <input id={`add-${kind}`} className="input" value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} placeholder={placeholder} />
        <button type="submit" className="btn btn-quiet" disabled={pending || !value.trim()}>Add</button>
      </form>
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
