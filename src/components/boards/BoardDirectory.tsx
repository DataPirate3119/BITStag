"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { type BoardSummary, roleLabel } from "@/lib/boards";
import { Crest } from "./Crest";
import { FollowButton } from "./FollowButton";
import styles from "./boards.module.css";

type Filter = "all" | "club" | "department";

function Card({ b }: { b: BoardSummary }) {
  const meta = [
    b.my_role ? roleLabel(b.my_role) : null,
    b.status === "unclaimed" ? "Not claimed yet" : `${b.members} ${b.members === 1 ? "member" : "members"}`,
    `${b.followers} following`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li className={styles.card}>
      <Crest name={b.name} shortName={b.short_name} type={b.type} />
      <Link href={`/boards/${b.id}`}>
        <div className={styles.cardName}>{b.name}</div>
        <div className={styles.cardMeta}>{meta}</div>
      </Link>
      {b.my_role || b.status !== "active" ? <span /> : <FollowButton board={b.id} following={b.following} name={b.name} />}
    </li>
  );
}

/** All boards, with yours first; filter by kind and search by name. */
export function BoardDirectory({ boards }: { boards: BoardSummary[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return boards.filter(
      (b) =>
        (filter === "all" || b.type === filter) &&
        (!needle || b.name.toLowerCase().includes(needle) || (b.short_name ?? "").toLowerCase().includes(needle)),
    );
  }, [boards, filter, q]);
  const mine = shown.filter((b) => b.my_role || b.following);
  const rest = shown.filter((b) => !b.my_role && !b.following);

  return (
    <>
      <div className={styles.filters}>
        <input
          type="search"
          className="input"
          placeholder="Search clubs and departments"
          aria-label="Search boards"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className={styles.segment} role="group" aria-label="Show">
          {(
            [
              ["all", "All"],
              ["club", "Clubs"],
              ["department", "Departments"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 && <p className="field-hint">No boards match that. Try a shorter name.</p>}
      {mine.length > 0 && (
        <>
          <h2 className={styles.groupTitle}>Yours</h2>
          <ul className={styles.list}>
            {mine.map((b) => (
              <Card key={b.id} b={b} />
            ))}
          </ul>
        </>
      )}
      {rest.length > 0 && (
        <>
          {mine.length > 0 && <h2 className={styles.groupTitle}>Everything else</h2>}
          <ul className={styles.list}>
            {rest.map((b) => (
              <Card key={b.id} b={b} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
