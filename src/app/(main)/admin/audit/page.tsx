import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Audit log" };

async function Log() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("audit_log")
    .select("id, actor_id, action, target_kind, target_id, details, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = data ?? [];
  if (rows.length === 0) return <p className={styles.lead}>Nothing logged yet.</p>;
  return (
    <ul className={styles.people}>
      {rows.map((r) => (
        <li key={r.id} className={styles.confirm} style={{ gap: "var(--space-1)" }}>
          <strong>{r.action.replaceAll("_", " ")}</strong>
          <span className="field-hint">
            {r.target_kind} {r.target_id} ·{" "}
            {new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
          </span>
          {r.details && Object.keys(r.details).length > 0 && (
            <code style={{ fontSize: "0.8rem", wordBreak: "break-all" }}>{JSON.stringify(r.details)}</code>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function AuditPage() {
  return (
    <>
      <h1>Audit log</h1>
      <p className={styles.lead}>The latest 100 admin and moderator actions.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Log />
      </Suspense>
    </>
  );
}
