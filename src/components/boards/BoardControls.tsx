"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { claimBoard, joinBoard, leaveBoard, requestRole } from "@/app/(main)/boards/board-actions";
import { ReportForm } from "@/components/safety/ReportForm";
import type { BoardPage } from "@/lib/boards";
import { FollowButton } from "./FollowButton";
import styles from "./boards.module.css";

type Mode = "idle" | "join" | "leave" | "role" | "report";

/** What you can do on a board: follow, join with its code, leave, ask for a role, claim it, report it. */
export function BoardControls({ board }: { board: Pick<BoardPage, "id" | "name" | "status" | "me"> }) {
  const { me } = board;
  const [mode, setMode] = useState<Mode>("idle");
  const [value, setValue] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const coordinator = me.role === "founder" || me.role === "coordinator";

  // A shared board card can carry the join code as #j=CODE (fragments never reach the server).
  const canJoin = !me.role && !me.banned && board.status === "active";
  useEffect(() => {
    const m = /(?:^#|&)j=([A-Za-z0-9]{4,20})/.exec(window.location.hash);
    if (!m || !canJoin) return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    // Reading the URL fragment has to wait for the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode("join");
    setValue(m[1].toUpperCase());
  }, [canJoin]);

  const open = (m: Mode) => {
    setMode(m);
    setValue("");
    setError(null);
  };
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) open("idle");
      else setError(r.error ?? "That didn't work. Try again.");
    });

  return (
    <>
      <div className={styles.actions}>
        {!me.role && (board.status === "active" || me.following) && <FollowButton board={board.id} following={me.following} name={board.name} />}
        {!me.role && !me.banned && board.status === "active" && mode !== "join" && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => open("join")}>
            Join with a code
          </button>
        )}
        {coordinator && (
          <Link href={`/boards/${board.id}/manage`} className="btn btn-primary btn-small">
            Manage board
          </Link>
        )}
        {me.role === "member" && !me.pending_role && mode !== "role" && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => open("role")}>
            Ask for a verified role
          </button>
        )}
        {me.role && mode !== "leave" && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => open("leave")}>
            Leave
          </button>
        )}
        {mode !== "report" && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => open("report")}>
            Report
          </button>
        )}
      </div>

      {me.pending_role && (
        <p className="field-hint">
          You asked to be shown as &ldquo;{me.pending_role}&rdquo;. A coordinator will confirm it.
        </p>
      )}
      {board.status === "unclaimed" && (
        <p className="field-hint">This board&apos;s coordinators haven&apos;t claimed it yet. You can follow it once they do.</p>
      )}
      {me.banned && <p className="field-hint">A coordinator removed you from this board, so you can&apos;t join it again.</p>}

      {mode === "join" && (
        <form
          className={styles.box}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => joinBoard(board.id, value));
          }}
        >
          <label htmlFor="join-code" style={{ fontWeight: 600 }}>
            Join code
          </label>
          <input
            id="join-code"
            className="input"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={20}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Ask a coordinator for it"
          />
          <p className="field-hint">Members of this board can see your name and photo in the member chat.</p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions} style={{ margin: 0 }}>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || !value.trim()}>
              {pending ? "Joining…" : "Join board"}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => open("idle")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === "leave" && (
        <div className={styles.box} role="alertdialog" aria-label="Leave this board">
          <p>
            Leave {board.name}? Your verified roles on it are removed. You keep following it
            {board.status === "active" ? ", and you can join again with a code" : ""}.
          </p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions} style={{ margin: 0 }}>
            <button type="button" className="btn btn-primary btn-small" disabled={pending} onClick={() => run(() => leaveBoard(board.id))}>
              {pending ? "Leaving…" : "Leave board"}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => open("idle")}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === "role" && (
        <form
          className={styles.box}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => requestRole(board.id, value));
          }}
        >
          <label htmlFor="role-title" style={{ fontWeight: 600 }}>
            Your role on this board
          </label>
          <input
            id="role-title"
            className="input"
            maxLength={40}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Design lead"
          />
          <p className="field-hint">Once a coordinator confirms it, the role shows on your profile until the academic year ends.</p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions} style={{ margin: 0 }}>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || !value.trim()}>
              {pending ? "Sending…" : "Send request"}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => open("idle")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === "report" && <ReportForm kind="board" target={board.id} name={board.name} onClose={() => open("idle")} />}

      {!coordinator && board.status !== "suspended" && (
        <details className={styles.disclose} style={{ marginTop: "var(--space-4)" }}>
          <summary>Run this {board.status === "unclaimed" ? "board? Claim it" : "board? Add yourself as a coordinator"}</summary>
          {claimed ? (
            <div className={styles.box} role="status">
              <p>
                You&apos;re now {claimed === "founder" ? "the founder" : "a coordinator"} of {board.name}.{" "}
                <Link href={`/boards/${board.id}/manage`}>Open the coordinator tools</Link>.
              </p>
            </div>
          ) : (
            <form
              className={styles.box}
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  setClaimError(null);
                  const r = await claimBoard(board.id, key);
                  if (r.ok) {
                    setClaimed(r.data?.role ?? "coordinator");
                    setKey("");
                  } else setClaimError(r.error);
                });
              }}
            >
              <p className="field-hint">
                The BITStag team gives each club and department a secret key. Enter it to become a coordinator. Other
                coordinators are told when someone claims.
              </p>
              <label htmlFor="board-key" style={{ fontWeight: 600 }}>
                Secret key
              </label>
              <input
                id="board-key"
                className="input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              {claimError && (
                <p className="error-text" role="alert">
                  {claimError}
                </p>
              )}
              <div>
                <button type="submit" className="btn btn-primary btn-small" disabled={pending || !key.trim()}>
                  {pending ? "Checking…" : "Claim"}
                </button>
              </div>
            </form>
          )}
        </details>
      )}
    </>
  );
}
