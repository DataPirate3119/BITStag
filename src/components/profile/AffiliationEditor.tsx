"use client";

import { useState, useTransition } from "react";
import { addAffiliation, removeAffiliation } from "@/app/(main)/profile/actions";
import styles from "./profile.module.css";

type Board = { id: string; name: string; short_name: string | null; type: "club" | "department" };
type Affiliation = { boardId: string; source: "manual" | "membership"; board: Omit<Board, "id"> };

export function AffiliationEditor({ type, boards, affiliations }: {
  type: "club" | "department";
  boards: Board[];
  affiliations: Affiliation[];
}) {
  const mine = affiliations.filter((a) => a.board?.type === type);
  const options = boards.filter((b) => b.type === type && !mine.some((m) => m.boardId === b.id));
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const noun = type === "club" ? "club" : "department";

  return (
    <div className={styles.row}>
      {mine.length > 0 && (
        <ul className={styles.chips} style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {mine.map((a) => (
            <li key={a.boardId} className={styles.chip}>
              {a.board.short_name || a.board.name}
              {a.source === "manual" && (
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove ${a.board.name}`}
                  onClick={() => start(async () => void (await removeAffiliation(a.boardId)))}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className={styles.inline}
        onSubmit={(e) => {
          e.preventDefault();
          if (!choice) return;
          start(async () => {
            const res = await addAffiliation(choice);
            if (res.ok) {
              setChoice("");
              setError(null);
            } else setError(res.error);
          });
        }}
      >
        <label htmlFor={`aff-${type}`} className="visually-hidden">Add a {noun}</label>
        <select id={`aff-${type}`} className="select" value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Add a {noun}</option>
          {options.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <button type="submit" className="btn btn-quiet" disabled={pending || !choice}>Add</button>
      </form>
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
