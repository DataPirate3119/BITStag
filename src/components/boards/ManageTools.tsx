"use client";

import { useState, useTransition } from "react";
import {
  decideRoleRequest,
  editBoard,
  grantRole,
  reconfirmRole,
  removeMember,
  removeRole,
  rotateBoardKey,
  rotateJoinCode,
  setCoordinator,
  setJoinEnabled,
  transferFounder,
  unbanMember,
} from "@/app/(main)/boards/board-actions";
import { AdminButton } from "@/components/admin/AdminButton";
import list from "@/components/linking/linking.module.css";
import { type BoardManage, roleLabel } from "@/lib/boards";
import { ShownOnce } from "./ShownOnce";
import styles from "./boards.module.css";

type R = { ok: boolean; error?: string };

function JoinCode({ board, m }: { board: string; m: BoardManage }) {
  return (
    <div className={styles.box}>
      <div className={styles.code} aria-label={`Join code ${m.join_code ?? "none"}`}>
        {m.join_code ?? "None"}
      </div>
      <p className="field-hint">
        {m.join_enabled
          ? "Share this code with new members. Anyone with it can join, so change it if it spreads too far."
          : "Joining is turned off. Nobody can join with a code until you turn it back on."}
      </p>
      <div className={styles.actions} style={{ margin: 0 }}>
        <AdminButton label="Change code" confirmLabel="Change code" run={() => rotateJoinCode(board)} />
        <AdminButton
          label={m.join_enabled ? "Turn off joining" : "Turn on joining"}
          run={() => setJoinEnabled(board, !m.join_enabled)}
        />
      </div>
    </div>
  );
}

function SecretKey({ board, m }: { board: string; m: BoardManage }) {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (key) {
    return (
      <ShownOnce
        value={key}
        note="This is the only time the new key is shown. Give it only to people who should become coordinators. The old key no longer works."
      />
    );
  }
  if (m.key?.revoked) return <p className="field-hint">The BITStag team revoked this board&apos;s key. Ask them for a new one.</p>;
  return (
    <div className={styles.box}>
      <p>
        {m.key?.disabled
          ? "The key was switched off after too many wrong tries. Make a new one to let more coordinators claim."
          : "Anyone with the secret key can become a coordinator, up to " + m.cap + " in all. Make a new key if the old one may have leaked."}
      </p>
      {error && <p className="error-text">{error}</p>}
      <div>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await rotateBoardKey(board);
              if (r.ok && r.data) setKey(r.data);
              else setError(r.ok ? "That didn't work. Try again." : r.error);
            })
          }
        >
          {pending ? "Making key…" : "Make a new key"}
        </button>
      </div>
    </div>
  );
}

function GrantRole({ board, user }: { board: string; user: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(true)}>
        Add role
      </button>
    );
  }
  return (
    <form
      style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await grantRole(board, user, title);
          if (r.ok) {
            setOpen(false);
            setTitle("");
          } else setError(r.error);
        });
      }}
    >
      <input className="input" aria-label="Role title" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Treasurer" />
      <button type="submit" className="btn btn-primary btn-small" disabled={pending || !title.trim()}>
        Add
      </button>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error && <span className="error-text">{error}</span>}
    </form>
  );
}

function Members({ board, m, meId }: { board: string; m: BoardManage; meId: string }) {
  const founder = m.my_role === "founder";
  return (
    <ul className={list.people}>
      {m.members.map((p) => {
        const isMe = p.id === meId;
        return (
          <li key={p.id} className={list.person} style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <a href={`/u/${p.id}`} className={list.personName}>
                {p.name}
                {isMe ? " (you)" : ""}
              </a>
              <div className={list.personMeta}>{roleLabel(p.role)}</div>
              {p.roles.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: "var(--space-2) 0 0", display: "grid", gap: "var(--space-1)" }}>
                  {p.roles.map((r) => (
                    <li key={r.id} style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
                      <span className={styles.roleChip}>{r.title}</span>
                      <span className="field-hint">until {new Date(r.confirmed_until).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                      <AdminButton label="Renew" run={() => reconfirmRole(r.id)} />
                      <AdminButton label="Remove" confirmLabel="Remove role" run={() => removeRole(r.id)} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className={styles.actions} style={{ margin: 0 }}>
              <GrantRole board={board} user={p.id} />
              {p.role === "member" && (
                <>
                  <AdminButton label="Make coordinator" confirmLabel="Make coordinator" run={() => setCoordinator(board, p.id, true)} />
                  <AdminButton label="Remove" confirmLabel="Remove from board" run={() => removeMember(board, p.id, false)} danger />
                  <AdminButton label="Remove and ban" confirmLabel="Remove and ban" run={() => removeMember(board, p.id, true)} danger />
                </>
              )}
              {p.role === "coordinator" && !isMe && (
                <AdminButton label="Remove as coordinator" confirmLabel="Make them a member" run={() => setCoordinator(board, p.id, false)} />
              )}
              {p.role === "coordinator" && isMe && (
                <AdminButton label="Step down as coordinator" confirmLabel="Step down" run={() => setCoordinator(board, p.id, false)} />
              )}
              {founder && p.role === "coordinator" && (
                <AdminButton label="Make founder" confirmLabel="Hand over founder role" run={() => transferFounder(board, p.id)} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function EditBoard({ board, shortName, description }: { board: string; shortName: string; description: string }) {
  const [s, setS] = useState(shortName);
  const [d, setD] = useState(description);
  const [msg, setMsg] = useState<R | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.box}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setMsg(await editBoard(board, { short_name: s, description: d })));
      }}
    >
      <label htmlFor="b-short" style={{ fontWeight: 600 }}>
        Short name
      </label>
      <input id="b-short" className="input" maxLength={30} value={s} onChange={(e) => setS(e.target.value)} />
      <label htmlFor="b-desc" style={{ fontWeight: 600 }}>
        About the board
      </label>
      <textarea id="b-desc" className="textarea" rows={4} maxLength={500} value={d} onChange={(e) => setD(e.target.value)} />
      {msg && (msg.ok ? <p role="status">Saved.</p> : <p className="error-text">{msg.error}</p>)}
      <div>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

export function ManageTools({
  board,
  m,
  meId,
  shortName,
  description,
}: {
  board: string;
  m: BoardManage;
  meId: string;
  shortName: string;
  description: string;
}) {
  const coordinators = m.members.filter((p) => p.role !== "member").length;
  return (
    <>
      <section className={list.section} aria-labelledby="m-code">
        <h2 id="m-code">Join code</h2>
        <JoinCode board={board} m={m} />
      </section>

      {m.requests.length > 0 && (
        <section className={list.section} aria-labelledby="m-req">
          <h2 id="m-req">Role requests</h2>
          <ul className={list.people}>
            {m.requests.map((q) => (
              <li key={q.id} className={list.person} style={{ gridTemplateColumns: "1fr auto" }}>
                <div>
                  <a href={`/u/${q.user_id}`} className={list.personName}>
                    {q.name}
                  </a>
                  <div className={list.personMeta}>Asks to be shown as &ldquo;{q.title}&rdquo;</div>
                </div>
                <span className={styles.actions} style={{ margin: 0 }}>
                  <AdminButton label="Confirm" run={() => decideRoleRequest(q.id, true)} />
                  <AdminButton label="Decline" confirmLabel="Decline" run={() => decideRoleRequest(q.id, false)} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={list.section} aria-labelledby="m-members">
        <h2 id="m-members">
          Members ({m.members.length}), {coordinators} of {m.cap} coordinator places used
        </h2>
        <Members board={board} m={m} meId={meId} />
      </section>

      {m.bans.length > 0 && (
        <section className={list.section} aria-labelledby="m-bans">
          <h2 id="m-bans">Banned</h2>
          <ul className={list.people}>
            {m.bans.map((b) => (
              <li key={b.id} className={list.person} style={{ gridTemplateColumns: "1fr auto" }}>
                <div className={list.personName}>{b.name}</div>
                <AdminButton label="Unban" confirmLabel="Unban" run={() => unbanMember(board, b.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={list.section} aria-labelledby="m-key">
        <h2 id="m-key">Secret key</h2>
        <SecretKey board={board} m={m} />
      </section>

      <section className={list.section} aria-labelledby="m-edit">
        <h2 id="m-edit">Board details</h2>
        <EditBoard board={board} shortName={shortName} description={description} />
      </section>
    </>
  );
}
