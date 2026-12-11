import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";
import { resolveVerification } from "../admin-actions";

export const metadata: Metadata = { title: "ID checks" };

type Review = { id: string; user_id: string; name: string; email: string; submitted_student_id: string; reason: string; created_at: string };

const REASON: Record<string, string> = {
  no_directory_entry: "Email not in the institute list",
  id_mismatch: "ID doesn't match the institute list",
  impersonation_report: "Reported as impersonation",
};

async function List() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_verification_queue");
  const rows = (data ?? []) as Review[];
  if (rows.length === 0) return <p className={styles.lead}>No Student IDs waiting for a check.</p>;
  return (
    <ul className={styles.people}>
      {rows.map((v) => (
        <li key={v.id} className={styles.confirm}>
          <p>
            <strong>
              <Link href={`/admin/users/${v.user_id}`}>{v.name}</Link>
            </strong>{" "}
            <span className="field-hint">{v.email}</span>
          </p>
          <p>
            Entered {v.submitted_student_id}. {REASON[v.reason] ?? v.reason}.
          </p>
          <div className={styles.row}>
            <AdminButton label="Approve" run={resolveVerification.bind(null, v.id, true)} />
            <AdminButton label="Reject" confirmLabel="Reject" danger run={resolveVerification.bind(null, v.id, false)} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function VerificationPage() {
  return (
    <>
      <h1>Student ID checks</h1>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <List />
      </Suspense>
    </>
  );
}
