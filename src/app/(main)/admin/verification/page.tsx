import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import { StudentListUpload } from "@/components/admin/StudentListUpload";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";
import { resolveVerification } from "../admin-actions";

export const metadata: Metadata = { title: "ID checks" };

type Review = {
  id: string;
  user_id: string;
  name: string;
  email: string;
  submitted_student_id: string;
  reason: string;
  created_at: string;
  list_name: string | null;
  list_student_id: string | null;
};
type ListStatus = {
  on_list: number;
  with_names: number;
  last_import: string | null;
  open_checks: number;
} | null;

const REASON: Record<string, string> = {
  no_directory_entry: "Email not in the institute list",
  id_mismatch: "ID doesn't match the institute list",
  name_mismatch: "Name doesn't match the institute list",
  impersonation_report: "Reported as impersonation",
};

async function List() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_verification_queue");
  const rows = (data ?? []) as Review[];
  if (rows.length === 0)
    return <p className={styles.lead}>No Student IDs waiting for a check.</p>;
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
          {(v.list_name || v.list_student_id) && (
            <p className="field-hint">
              The list says:{" "}
              {[v.list_name, v.list_student_id].filter(Boolean).join(", ")}
            </p>
          )}
          <div className={styles.row}>
            <AdminButton
              label="Approve"
              run={resolveVerification.bind(null, v.id, true)}
            />
            <AdminButton
              label="Reject"
              confirmLabel="Reject"
              danger
              run={resolveVerification.bind(null, v.id, false)}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

async function ListStatusPanel() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_student_list_status");
  const s = data as ListStatus;
  return (
    <section className={styles.section}>
      <h2>Institute student list</h2>
      <p className={styles.lead}>
        {s && s.on_list > 0
          ? `${s.on_list} students on the list${s.with_names < s.on_list ? ` (${s.with_names} with names)` : ""}, last updated ${new Date(
              s.last_import ?? "",
            ).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.`
          : "No list uploaded yet, so every sign-up waits here."}{" "}
        Sign-ups whose email, Student ID and name match the list are verified
        automatically. Only the ones that don&apos;t match appear below.
      </p>
      <StudentListUpload />
    </section>
  );
}

export default function VerificationPage() {
  return (
    <>
      <h1>Student ID checks</h1>
      <Suspense fallback={null}>
        <ListStatusPanel />
      </Suspense>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <List />
      </Suspense>
    </>
  );
}
