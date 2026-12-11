import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Users" };

type Row = { id: string; name: string; student_id: string | null; email: string; status: string; id_verification: string };

async function Results({ searchParams }: { searchParams: PageProps<"/admin/users">["searchParams"] }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const supabase = await createClient();
  const rows = q.length >= 2 ? (((await supabase.rpc("admin_find_users", { p_query: q })).data ?? []) as Row[]) : [];
  return (
    <>
      <form action="/admin/users" role="search" className={styles.form}>
        <label htmlFor="q" className="visually-hidden">Find a person</label>
        <input id="q" name="q" type="search" className="input" defaultValue={q} placeholder="Name, Student ID or email" />
      </form>
      {q.length >= 2 && rows.length === 0 && <p className={styles.lead} style={{ marginTop: "var(--space-4)" }}>Nobody matches.</p>}
      <ul className={styles.people}>
        {rows.map((r) => (
          <li key={r.id} className={styles.person}>
            <span className={styles.mini} aria-hidden="true">{r.name[0]?.toUpperCase()}</span>
            <Link href={`/admin/users/${r.id}`}>
              <div className={styles.personName}>{r.name}</div>
              <div className={styles.personMeta}>{[r.student_id, r.email].filter(Boolean).join(", ")}</div>
            </Link>
            {r.status !== "active" ? <span className={styles.pill}>{r.status}</span> : <span />}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <>
      <h1>Users</h1>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </>
  );
}
