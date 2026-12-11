import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import { ReassignId } from "@/components/admin/ReassignId";
import styles from "@/components/linking/linking.module.css";
import { isUuid } from "@/lib/linking";
import { createClient } from "@/lib/supabase/server";
import { setRole, setUserStatus } from "../../admin-actions";

export const metadata: Metadata = { title: "User" };

type AdminUser = {
  id: string;
  name: string;
  student_id: string | null;
  email: string;
  status: string;
  id_verification: string;
  onboarded_at: string | null;
  created_at: string;
  roles: string[];
  link_count: number;
  open_reports: number;
};

async function Detail({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) return <p>Not a user id.</p>;
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_user", { p_user: id });
  const u = data as AdminUser | null;
  if (!u) return <p>User not found.</p>;
  const facts: [string, string][] = [
    ["Email", u.email],
    ["Student ID", `${u.student_id ?? "none"} (${u.id_verification.replace("_", " ")})`],
    ["Status", u.status],
    ["Joined", new Date(u.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })],
    ["Links", String(u.link_count)],
    ["Open reports", String(u.open_reports)],
    ["Roles", u.roles.join(", ") || "none"],
  ];
  return (
    <>
      <h1>{u.name}</h1>
      <dl style={{ display: "grid", gap: "var(--space-2)", margin: "var(--space-4) 0" }}>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="field-hint">{k}</dt>
            <dd style={{ margin: 0 }}>{v}</dd>
          </div>
        ))}
      </dl>
      <section className={styles.section}>
        <h2>Account</h2>
        <div className={styles.row}>
          {u.status === "suspended" ? (
            <AdminButton label="Restore account" confirmLabel="Restore" withNote run={setUserStatus.bind(null, u.id, "active")} />
          ) : (
            <AdminButton label="Suspend" confirmLabel="Suspend" withNote danger run={setUserStatus.bind(null, u.id, "suspended")} />
          )}
          {u.roles.includes("moderator") ? (
            <AdminButton label="Remove moderator" confirmLabel="Remove" run={setRole.bind(null, u.id, "moderator", false)} />
          ) : (
            <AdminButton label="Make moderator" confirmLabel="Make moderator" run={setRole.bind(null, u.id, "moderator", true)} />
          )}
        </div>
      </section>
      <section className={styles.section}>
        <h2>Student ID</h2>
        <p className={styles.lead}>
          Give this person a Student ID, for example after an impersonation report. Whoever holds it now loses it and goes
          back to ID review.
        </p>
        <ReassignId userId={u.id} />
      </section>
    </>
  );
}

export default function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Detail params={params} />
    </Suspense>
  );
}
