"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { adminCreateBoard, adminIssueMissingKeys, adminSetBoardSuspended, adminIssueKey, adminRemoveCoordinator, adminRevokeKey } from "@/app/(main)/boards/board-actions";
import { AdminButton } from "@/components/admin/AdminButton";
import list from "@/components/linking/linking.module.css";
import { type AdminBoard, roleLabel } from "@/lib/boards";
import { ShownOnce } from "./ShownOnce";
import styles from "./boards.module.css";

function keyStatus(k: AdminBoard["key"]): string {
  if (!k) return "No key issued";
  if (k.revoked_at) return "Key revoked";
  if (k.disabled_at) return `Key switched off after ${k.failures} wrong tries`;
  return `Key issued ${new Date(k.issued_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}${k.failures ? `, ${k.failures} wrong tries` : ""}`;
}

function IssueKey({ board, name, again }: { board: string; name: string; again: boolean }) {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (key) return <ShownOnce value={key} note={`Secret key for ${name}. It's shown only now: send it to the coordinators privately.`} />;
  return (
    <span>
      <button
        type="button"
        className="btn btn-quiet btn-small"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await adminIssueKey(board);
            if (r.ok && r.data) setKey(r.data);
            else setError(r.ok ? "That didn't work." : r.error);
          })
        }
      >
        {pending ? "Issuing…" : again ? "Issue a new key" : "Issue key"}
      </button>
      {error && <span className="error-text"> {error}</span>}
    </span>
  );
}

function CreateBoard() {
  const [name, setName] = useState("");
  const [type, setType] = useState<"club" | "department">("club");
  const [shortName, setShortName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; error?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.box}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await adminCreateBoard({ name, type, short_name: shortName, description: "" });
          setMsg(r);
          if (r.ok) {
            setName("");
            setShortName("");
          }
        });
      }}
    >
      <label htmlFor="nb-name" style={{ fontWeight: 600 }}>
        Name
      </label>
      <input id="nb-name" className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="nb-short" style={{ fontWeight: 600 }}>
        Short name (optional)
      </label>
      <input id="nb-short" className="input" maxLength={30} value={shortName} onChange={(e) => setShortName(e.target.value)} />
      <label htmlFor="nb-type" style={{ fontWeight: 600 }}>
        Kind
      </label>
      <select id="nb-type" className="input" value={type} onChange={(e) => setType(e.target.value as "club" | "department")}>
        <option value="club">Club</option>
        <option value="department">Department</option>
      </select>
      {msg && (msg.ok ? <p role="status">Added. Issue its key below.</p> : <p className="error-text">{msg.error}</p>)}
      <div>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !name.trim()}>
          {pending ? "Adding…" : "Add board"}
        </button>
      </div>
    </form>
  );
}

function IssueAll({ missing }: { missing: number }) {
  const [keys, setKeys] = useState<{ name: string; key: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (keys) {
    const csv = "board,secret key\n" + keys.map((k) => `"${k.name.replace(/"/g, '""')}",${k.key}`).join("\n") + "\n";
    return (
      <div className={styles.box} role="status">
        <p>
          {keys.length} {keys.length === 1 ? "key" : "keys"} issued. Download the list now: the keys are not shown again.
          Send each one privately to that board&apos;s coordinators.
        </p>
        <div>
          <a className="btn btn-primary btn-small" href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`} download="bitstag-board-keys.csv">
            Download keys (CSV)
          </a>
        </div>
      </div>
    );
  }
  if (missing === 0) return null;
  return (
    <div className={styles.box}>
      <p>
        {missing} {missing === 1 ? "board has" : "boards have"} no working key yet.
      </p>
      {error && <p className="error-text">{error}</p>}
      <div>
        <button
          type="button"
          className="btn btn-primary btn-small"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await adminIssueMissingKeys();
              if (r.ok) setKeys(r.data ?? []);
              else setError(r.error);
            })
          }
        >
          {pending ? "Issuing…" : "Issue keys for all of them"}
        </button>
      </div>
    </div>
  );
}

export function AdminBoards({ boards }: { boards: AdminBoard[] }) {
  const [q, setQ] = useState("");
  const shown = boards.filter((b) => !q.trim() || b.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <IssueAll
        missing={boards.filter((b) => b.status !== "suspended" && (!b.key || b.key.revoked_at || b.key.disabled_at)).length}
      />
      <details className={styles.disclose} style={{ marginTop: "var(--space-4)" }}>
        <summary>Add a club or department</summary>
        <CreateBoard />
      </details>
      <div className={styles.filters}>
        <input type="search" className="input" placeholder="Search boards" aria-label="Search boards" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className={list.people}>
        {shown.map((b) => (
          <li key={b.id} className={list.person} style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <Link href={`/boards/${b.id}`} className={list.personName}>
                {b.name}
              </Link>
              <div className={list.personMeta}>
                {b.type === "club" ? "Club" : "Department"}, {b.status}, {b.members} members. {keyStatus(b.key)}.
              </div>
              {b.coordinators.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: "var(--space-2) 0 0", display: "grid", gap: "var(--space-1)" }}>
                  {b.coordinators.map((c) => (
                    <li key={c.id} style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
                      <Link href={`/u/${c.id}`}>{c.name}</Link>
                      <span className="field-hint">{roleLabel(c.role)}</span>
                      <AdminButton
                        label="Remove as coordinator"
                        confirmLabel="Make them a member"
                        run={() => adminRemoveCoordinator(b.id, c.id)}
                        danger
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className={styles.actions} style={{ margin: 0 }}>
              <IssueKey board={b.id} name={b.name} again={Boolean(b.key)} />
              {b.key && !b.key.revoked_at && (
                <AdminButton label="Revoke key" confirmLabel="Revoke key" run={() => adminRevokeKey(b.id)} danger />
              )}
              {b.status === "suspended" ? (
                <AdminButton label="Restore board" confirmLabel="Restore" run={() => adminSetBoardSuspended(b.id, false, b.coordinators.length > 0)} />
              ) : (
                <AdminButton
                  label="Suspend board"
                  confirmLabel="Suspend: hide it from everyone"
                  run={() => adminSetBoardSuspended(b.id, true, b.coordinators.length > 0)}
                  danger
                />
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
