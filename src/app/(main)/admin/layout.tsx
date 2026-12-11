import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MfaGate } from "@/components/admin/MfaGate";
import styles from "@/components/linking/linking.module.css";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Admin area gate. Not staff: a plain 404. Staff without a second factor in
 * this session: the authenticator step. The database enforces the same
 * rules, so this page gate is only for a clear experience.
 */
async function Gate({ children }: { children: React.ReactNode }) {
  await requireOnboarded();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_staff_status");
  const s = data as { roles: string[]; aal2: boolean } | null;
  if (!s || s.roles.length === 0) notFound();
  if (!s.aal2) return <MfaGate />;
  const admin = s.roles.includes("admin");
  return (
    <>
      <nav aria-label="Admin" className={styles.row} style={{ margin: "var(--space-4) 0 var(--space-6)" }}>
        <Link href="/admin" className="btn btn-quiet btn-small">Reports</Link>
        {admin && (
          <>
            <Link href="/admin/verification" className="btn btn-quiet btn-small">ID checks</Link>
            <Link href="/admin/users" className="btn btn-quiet btn-small">Users</Link>
            <Link href="/admin/boards" className="btn btn-quiet btn-small">Boards</Link>
            <Link href="/admin/flags" className="btn btn-quiet btn-small">Features</Link>
            <Link href="/admin/fest" className="btn btn-quiet btn-small">Fest</Link>
            <Link href="/admin/audit" className="btn btn-quiet btn-small">Audit log</Link>
          </>
        )}
      </nav>
      {children}
    </>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<p className="field-hint">Checking access…</p>}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
