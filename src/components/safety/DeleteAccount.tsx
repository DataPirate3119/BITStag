"use client";

import { useState, useTransition } from "react";
import { deleteMyAccount } from "@/app/(main)/safety-actions";
import styles from "@/components/linking/linking.module.css";

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [boards, setBoards] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button type="button" className={`btn btn-quiet ${styles.danger}`} onClick={() => setOpen(true)}>
        Delete my account
      </button>
    );
  }

  function submit(leaveBoards: boolean) {
    setError(null);
    start(async () => {
      const r = await deleteMyAccount(confirm, leaveBoards);
      // On success the action redirects to the sign-in page.
      if (r.error === "sole_coordinator" && r.boards) setBoards(r.boards);
      else setError(r.error);
    });
  }

  return (
    <form
      className={styles.confirm}
      onSubmit={(e) => {
        e.preventDefault();
        submit(boards !== null);
      }}
    >
      <p>
        This permanently deletes your profile, photos, links, how-we-met notes, messages, posts, wing membership, board
        roles and any pending requests. It can&apos;t be undone.
      </p>
      {boards && (
        <div role="alert">
          <p>
            You&apos;re the only coordinator of {boards.map((b) => b.name).join(", ")}. Ideally hand it over to someone
            first. If you delete anyway, the board is left without a coordinator and the BITStag admin is told.
          </p>
        </div>
      )}
      <div className="field">
        <label htmlFor="confirm-delete">Type DELETE to confirm</label>
        <input
          id="confirm-delete"
          className="input"
          autoComplete="off"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className={styles.row}>
        <button
          type="submit"
          className="btn btn-primary btn-small"
          disabled={pending || confirm.trim().toUpperCase() !== "DELETE"}
        >
          {pending ? "Deleting…" : boards ? "Delete anyway" : "Delete my account"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(false)}>
          Keep my account
        </button>
      </div>
    </form>
  );
}
