"use client";

import { useState, useTransition } from "react";
import { addPinnedLink, movePinnedLink, removePinnedLink } from "@/app/(main)/boards/board-actions";
import { AdminButton } from "@/components/admin/AdminButton";
import { linkDomain, type PinnedLink } from "@/lib/boards";
import styles from "./boards.module.css";

export function PinnedLinksEditor({ board, links }: { board: string; links: PinnedLink[] }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {links.length > 0 && (
        <ul className={styles.pins}>
          {links.map((l, i) => (
            <li key={l.id} className={styles.pin}>
              <div>
                <div style={{ fontWeight: 700 }}>{l.title}</div>
                <div className={styles.pinDomain}>{linkDomain(l.url)}</div>
              </div>
              <span className={styles.actions} style={{ margin: 0 }}>
                {i > 0 && <AdminButton label="Up" run={() => movePinnedLink(board, l.id, -1)} />}
                {i < links.length - 1 && <AdminButton label="Down" run={() => movePinnedLink(board, l.id, 1)} />}
                <AdminButton label="Remove" confirmLabel="Remove link" run={() => removePinnedLink(l.id)} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {links.length < 10 ? (
        <form
          className={styles.box}
          style={{ marginTop: "var(--space-4)" }}
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await addPinnedLink(board, { title, url });
              if (!r.ok) return setError(r.error);
              setTitle("");
              setUrl("");
            });
          }}
        >
          <label htmlFor="pin-title" style={{ fontWeight: 600 }}>
            Link title
          </label>
          <input id="pin-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Recruitment form" />
          <label htmlFor="pin-url" style={{ fontWeight: 600 }}>
            Link
          </label>
          <input
            id="pin-url"
            className="input"
            type="url"
            inputMode="url"
            maxLength={2000}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://forms.gle/…"
          />
          <p className="field-hint">Links only, starting with https://. Up to 10. Everyone on campus can see them.</p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || !title.trim() || !url.trim()}>
              {pending ? "Pinning…" : "Pin link"}
            </button>
          </div>
        </form>
      ) : (
        <p className="field-hint">This board has 10 pinned links, the most allowed. Remove one to add another.</p>
      )}
    </>
  );
}
