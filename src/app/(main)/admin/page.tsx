import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";
import { deleteContent, resolveReport, setUserStatus } from "./admin-actions";

export const metadata: Metadata = { title: "Reports" };

type Report = {
  id: string;
  target_kind: string;
  target_id: string;
  target_label: string | null;
  is_impersonation: boolean;
  reason: string;
  created_at: string;
  reporter_id: string | null;
  reporter_name: string | null;
  open_on_target: number;
};

const KIND: Record<string, string> = {
  user: "Person",
  message: "Message",
  post: "Post",
  profile_prompt: "Profile prompt",
  wanted_post: "Wanted post",
  announcement: "Announcement",
  board: "Board",
  board_chat_message: "Board chat message",
  board_event: "Event",
  pinned_link: "Pinned link",
  intro_request: "Intro request",
};

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

async function Queue() {
  const supabase = await createClient();
  const [{ data }, { data: staff }] = await Promise.all([
    supabase.rpc("admin_reports", { p_status: "open" }),
    supabase.rpc("my_staff_status"),
  ]);
  const isAdmin = ((staff as { roles: string[] } | null)?.roles ?? []).includes("admin");
  const reports = (data ?? []) as Report[];
  if (reports.length === 0) {
    return <p className={styles.lead}>No open reports. Quiet day on campus.</p>;
  }
  return (
    <ul className={styles.people}>
      {reports.map((r) => (
        <li key={r.id} className={styles.confirm}>
          <div className={styles.row}>
            <span className={styles.pill}>{KIND[r.target_kind] ?? r.target_kind}</span>
            {r.is_impersonation && <span className={`${styles.pill} ${styles.pillAccent}`}>Impersonation</span>}
            {r.open_on_target > 1 && <span className={styles.pill}>{r.open_on_target} open reports</span>}
          </div>
          <p>
            <strong>
              {r.target_kind === "user" ? (
                <Link href={`/admin/users/${r.target_id}`}>{r.target_label ?? r.target_id}</Link>
              ) : r.target_kind === "post" ? (
                <Link href={`/p/${r.target_id}`}>Open the reported post</Link>
              ) : (
                r.target_id
              )}
            </strong>
          </p>
          <p>{r.reason}</p>
          <p className="field-hint">
            Reported by {r.reporter_name ?? "a deleted account"} on {when(r.created_at)}
          </p>
          <div className={styles.row}>
            {isAdmin && r.target_kind === "user" && (
              <AdminButton
                label="Suspend person"
                confirmLabel="Suspend"
                withNote
                danger
                run={setUserStatus.bind(null, r.target_id, "suspended")}
              />
            )}
            {isAdmin && r.target_kind !== "user" && r.target_kind !== "board" && (
              <AdminButton
                label="Delete content"
                confirmLabel="Delete"
                withNote
                danger
                run={deleteContent.bind(null, r.target_kind, r.target_id)}
              />
            )}
            <AdminButton label="Mark handled" confirmLabel="Mark handled" withNote run={resolveReport.bind(null, r.id, "actioned")} />
            <AdminButton label="Dismiss" confirmLabel="Dismiss" withNote run={resolveReport.bind(null, r.id, "dismissed")} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  return (
    <>
      <h1>Reports</h1>
      <Suspense fallback={<p className="field-hint">Loading the queue…</p>}>
        <Queue />
      </Suspense>
    </>
  );
}
