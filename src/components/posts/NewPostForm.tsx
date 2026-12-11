"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPost } from "@/app/(main)/post-actions";
import { toWebp } from "@/lib/image";
import { CAPTION_MAX } from "@/lib/posts";
import { createClient } from "@/lib/supabase/client";
import styles from "./posts.module.css";

/** Pick a photo, resize it in the browser (drops EXIF and location), add a caption, share. */
export function NewPostForm({ userId }: { userId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<"public" | "linked">("public");
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setPreparing(true);
    try {
      const b = await toWebp(file, 1440, 0.85);
      setBlob(b);
      setPreview(URL.createObjectURL(b));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that image. Try another one.");
    } finally {
      setPreparing(false);
    }
  }

  function share(e: React.FormEvent) {
    e.preventDefault();
    if (!blob) return;
    setError(null);
    start(async () => {
      const path = `${userId}/${crypto.randomUUID()}.webp`;
      const { error: upErr } = await createClient()
        .storage.from("posts")
        .upload(path, blob, { contentType: "image/webp", upsert: false });
      if (upErr) {
        setError("Upload failed. Check your connection and try again.");
        return;
      }
      let r: Awaited<ReturnType<typeof createPost>>;
      try {
        r = await createPost({ path, caption, visibility });
      } catch {
        // The share didn't go through: don't leave the photo behind.
        await createClient().storage.from("posts").remove([path]);
        setError("Couldn't share that. Check your connection and try again.");
        return;
      }
      if (!r.ok) {
        setError(r.error);
        return;
      }
      router.push(`/p/${r.data}`);
    });
  }

  return (
    <form className={styles.form} onSubmit={share}>
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
      {preview ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          <img className={styles.preview} src={preview} alt="Your photo" />
          <div>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => input.current?.click()} disabled={pending}>
              Choose another photo
            </button>
          </div>
        </>
      ) : (
        <button type="button" className={styles.picker} onClick={() => input.current?.click()} disabled={preparing}>
          <strong>{preparing ? "Preparing photo…" : "Choose a photo"}</strong>
          <span>JPG, PNG or WebP. Location and camera details are removed before upload.</span>
        </button>
      )}

      <label htmlFor="post-caption" style={{ fontWeight: 600 }}>
        Caption (optional)
      </label>
      <textarea
        id="post-caption"
        className="textarea"
        rows={3}
        maxLength={CAPTION_MAX}
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Sunset from the Meera hostel terrace"
      />
      <span className={styles.count}>
        {caption.length}/{CAPTION_MAX}
      </span>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: "var(--space-2)" }}>
        <legend style={{ fontWeight: 600, padding: 0, marginBottom: "var(--space-2)" }}>Who can see it</legend>
        <div className={styles.choice}>
          <label>
            <input type="radio" name="visibility" checked={visibility === "public"} onChange={() => setVisibility("public")} />
            Everyone on campus
          </label>
          <label>
            <input type="radio" name="visibility" checked={visibility === "linked"} onChange={() => setVisibility("linked")} />
            Only people I&apos;m linked with
          </label>
        </div>
      </fieldset>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div>
        <button type="submit" className="btn btn-primary" disabled={!blob || pending}>
          {pending ? "Sharing…" : "Share post"}
        </button>
      </div>
    </form>
  );
}
