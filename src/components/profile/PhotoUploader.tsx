"use client";

import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { toWebp } from "@/lib/image";
import { removePhoto, setPhoto } from "@/app/(main)/profile/actions";
import styles from "./profile.module.css";

export function PhotoUploader({ userId, hasPhoto }: { userId: string; hasPhoto: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    start(async () => {
      try {
        const blob = await toWebp(file);
        const path = `${userId}/${crypto.randomUUID()}.webp`;
        const supabase = createClient();
        const { error: upErr } = await supabase.storage
          .from("avatars")
          .upload(path, blob, { contentType: "image/webp", upsert: false });
        if (upErr) throw new Error("Upload failed. Try again.");
        const res = await setPhoto(path);
        if (!res.ok) throw new Error(res.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed. Try again.");
      }
    });
  }

  return (
    <div id="photo" className={styles.row} style={{ marginTop: "var(--space-3)", justifyItems: "center" }}>
      <input ref={input} type="file" accept="image/*" hidden onChange={onPick} />
      <button type="button" className="btn btn-quiet btn-small" onClick={() => input.current?.click()} disabled={pending}>
        {pending ? "Uploading…" : hasPhoto ? "Change photo" : "Add photo"}
      </button>
      {hasPhoto && !pending && (
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={() => start(async () => void (await removePhoto()))}
        >
          Remove
        </button>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
