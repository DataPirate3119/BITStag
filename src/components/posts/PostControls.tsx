"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deletePost, updatePost } from "@/app/(main)/post-actions";
import { ReportForm } from "@/components/safety/ReportForm";
import { CAPTION_MAX } from "@/lib/posts";
import styles from "./posts.module.css";

/** Edit or delete your own post; report someone else's. */
export function PostControls({
  id,
  mine,
  caption,
  visibility,
  authorName,
  backHref,
}: {
  id: string;
  mine: boolean;
  caption: string | null;
  visibility: "public" | "linked";
  authorName: string;
  backHref: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "edit" | "delete" | "report">("idle");
  const [text, setText] = useState(caption ?? "");
  const [vis, setVis] = useState(visibility);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!mine) {
    return mode === "report" ? (
      <ReportForm kind="post" target={id} name={authorName} onClose={() => setMode("idle")} />
    ) : (
      <div className={styles.actions}>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("report")}>
          Report post
        </button>
      </div>
    );
  }

  if (mode === "edit") {
    return (
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await updatePost({ id, caption: text, visibility: vis });
            if (r.ok) setMode("idle");
            else setError(r.error);
          });
        }}
      >
        <label htmlFor="edit-caption" style={{ fontWeight: 600 }}>
          Caption
        </label>
        <textarea id="edit-caption" className="textarea" rows={3} maxLength={CAPTION_MAX} value={text} onChange={(e) => setText(e.target.value)} />
        <div className={styles.choice} role="radiogroup" aria-label="Who can see it">
          <label>
            <input type="radio" name="vis" checked={vis === "public"} onChange={() => setVis("public")} />
            Everyone on campus
          </label>
          <label>
            <input type="radio" name="vis" checked={vis === "linked"} onChange={() => setVis("linked")} />
            Only people I&apos;m linked with
          </label>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-small"
            onClick={() => {
              setText(caption ?? "");
              setVis(visibility);
              setError(null);
              setMode("idle");
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  if (mode === "delete") {
    return (
      <div className={styles.form} role="alertdialog" aria-label="Delete this post?">
        <p style={{ margin: 0 }}>Delete this post? The photo is removed for good.</p>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await deletePost(id);
                if (r.ok) router.replace(backHref);
                else setError(r.error);
              })
            }
          >
            {pending ? "Deleting…" : "Delete post"}
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("idle")}>
            Keep it
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.actions}>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("edit")}>
        Edit
      </button>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("delete")}>
        Delete
      </button>
    </div>
  );
}
