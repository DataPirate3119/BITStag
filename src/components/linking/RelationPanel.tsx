"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { blockUser, saveNote, unlinkUser } from "@/app/(main)/link-actions";
import { ReportForm } from "@/components/safety/ReportForm";
import { HOW_WE_MET_TAGS, tagLabel } from "@/lib/linking";
import styles from "./linking.module.css";

type Note = { body: string | null; tag: string | null } | null;
export type Relation = {
  relation: "linked" | "stranger";
  wingies: boolean;
  link: { id: string; created_at: string; my_note: Note; their_note: Note } | null;
};

function noteText(n: Note) {
  if (!n) return null;
  return [tagLabel(n.tag), n.body].filter(Boolean).join(": ");
}

function NoteEditor({ linkId, note, onDone }: { linkId: string; note: Note; onDone: () => void }) {
  const [body, setBody] = useState(note?.body ?? "");
  const [tag, setTag] = useState(note?.tag ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.confirm}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveNote({ linkId, body, tag: tag || null });
          if (r.ok) onDone();
          else setError(r.error);
        });
      }}
    >
      <div className="field">
        <label htmlFor="met-where">Where you met</label>
        <select id="met-where" className="select" value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">Pick a place</option>
          {HOW_WE_MET_TAGS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="met-note">Note</label>
        <input
          id="met-note"
          className="input"
          maxLength={100}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-describedby="met-note-hint"
        />
        <span id="met-note-hint" className="field-hint">
          Only the two of you see this. {100 - body.length} characters left.
        </span>
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className={styles.row}>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
          {pending ? "Saving…" : "Save note"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Link, note, unlink and block controls on someone else's profile. */
export function RelationPanel({ userId, name, rel }: { userId: string; name: string; rel: Relation }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "note" | "unlink" | "block" | "report">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const link = rel.link;

  function run(action: () => Promise<{ ok: boolean; error?: string }>, after: () => void) {
    setError(null);
    start(async () => {
      const r = await action();
      if (r.ok) after();
      else setError(r.error ?? "Something went wrong.");
    });
  }

  return (
    <section className={styles.panel} aria-label={`You and ${name}`}>
      <div className={styles.row}>
        {rel.wingies && <span className={styles.pill}>Wingies</span>}
        {link ? (
          <>
            <span className={`${styles.pill} ${styles.pillAccent}`}>Linked</span>
            <Link href={`/chats/${userId}`} className="btn btn-primary btn-small">
              Message {name}
            </Link>
          </>
        ) : (
          <Link href={`/link/${userId}`} className="btn btn-primary btn-small">
            Link with {name}
          </Link>
        )}
      </div>

      {link && mode !== "note" && (
        <div>
          {noteText(link.my_note) ? (
            <p>
              <strong>Your note:</strong> {noteText(link.my_note)}{" "}
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("note")}>
                Edit
              </button>
            </p>
          ) : (
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("note")}>
              Add how you met
            </button>
          )}
          {noteText(link.their_note) && (
            <p className={styles.note} style={{ marginTop: "var(--space-2)" }}>
              Their note: {noteText(link.their_note)}
            </p>
          )}
        </div>
      )}
      {link && mode === "note" && (
        <NoteEditor
          linkId={link.id}
          note={link.my_note}
          onDone={() => {
            setMode("idle");
            router.refresh();
          }}
        />
      )}

      {mode === "unlink" && (
        <div className={styles.confirm} role="group" aria-label="Confirm unlink">
          <p>
            Unlink from {name}? You&apos;ll stop seeing each other&apos;s Linked only details and both how-we-met notes are
            deleted.
          </p>
          <div className={styles.row}>
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={pending}
              onClick={() => run(() => unlinkUser(userId), () => setMode("idle"))}
            >
              {pending ? "Unlinking…" : "Unlink"}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("idle")}>
              Keep link
            </button>
          </div>
        </div>
      )}
      {mode === "block" && (
        <div className={styles.confirm} role="group" aria-label="Confirm block">
          <p>
            Block {name}? You won&apos;t see each other in search, profiles or wings, and any link between you ends. They
            aren&apos;t told. You can unblock from your Links page.
          </p>
          <div className={styles.row}>
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={pending}
              onClick={() => run(() => blockUser(userId), () => router.push("/links"))}
            >
              {pending ? "Blocking…" : "Block"}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("idle")}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {mode === "report" && (
        <ReportForm kind="user" target={userId} name={name} onClose={() => setMode("idle")} />
      )}
      {error && <p className="error-text">{error}</p>}

      {mode === "idle" && (
        <div className={styles.row}>
          {link && (
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("unlink")}>
              Unlink
            </button>
          )}
          <button type="button" className={`btn btn-quiet btn-small ${styles.danger}`} onClick={() => setMode("block")}>
            Block
          </button>
          <button type="button" className={`btn btn-quiet btn-small ${styles.danger}`} onClick={() => setMode("report")}>
            Report
          </button>
        </div>
      )}
    </section>
  );
}
