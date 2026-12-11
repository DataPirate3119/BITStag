"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { postAnnouncement } from "@/app/(main)/boards/board-actions";
import { toWebp } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import styles from "./boards.module.css";

/** Post an announcement to followers and members, with an optional photo. */
export function AnnouncementForm({ board }: { board: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      const b = await toWebp(file, 1440, 0.85);
      setBlob(b);
      setPreview(URL.createObjectURL(b));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that image. Try another one.");
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    start(async () => {
      let path: string | null = null;
      const storage = createClient().storage.from("announcement-images");
      if (blob) {
        path = `${board}/${crypto.randomUUID()}.webp`;
        const { error: upErr } = await storage.upload(path, blob, { contentType: "image/webp", upsert: false });
        if (upErr) {
          setError("Photo upload failed. Check your connection and try again.");
          return;
        }
      }
      let r: Awaited<ReturnType<typeof postAnnouncement>>;
      try {
        r = await postAnnouncement(board, { title, body, image_path: path });
      } catch {
        if (path) await storage.remove([path]);
        setError("Couldn't post that. Check your connection and try again.");
        return;
      }
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setTitle("");
      setBody("");
      setBlob(null);
      setPreview(null);
      setDone(true);
    });
  }

  return (
    <form className={styles.box} onSubmit={submit} style={{ maxWidth: 620 }}>
      <label htmlFor="ann-title" style={{ fontWeight: 600 }}>
        Title
      </label>
      <input id="ann-title" className="input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Auditions this Friday" />
      <label htmlFor="ann-body" style={{ fontWeight: 600 }}>
        Message
      </label>
      <textarea
        id="ann-body"
        className="textarea"
        rows={4}
        maxLength={1000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Where, when, and what to bring."
      />
      <span className="field-hint">{body.length}/1000</span>
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
      {preview ? (
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          <img src={preview} alt="Photo to post" className={styles.noticeImage} />
          <button
            type="button"
            className="btn btn-quiet btn-small"
            onClick={() => {
              setBlob(null);
              setPreview(null);
            }}
          >
            Remove photo
          </button>
        </div>
      ) : (
        <div>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => input.current?.click()}>
            Add a photo (optional)
          </button>
        </div>
      )}
      <p className="field-hint">Followers and members get a notification. A board can post 2 announcements a day.</p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {done && <p role="status">Posted. It&apos;s on the board now.</p>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending || !title.trim() || !body.trim()}>
          {pending ? "Posting…" : "Post announcement"}
        </button>
      </div>
    </form>
  );
}
