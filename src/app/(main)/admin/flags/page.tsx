import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";
import { setFlag } from "../admin-actions";

export const metadata: Metadata = { title: "Features" };

async function Flags() {
  const supabase = await createClient();
  const { data } = await supabase.from("feature_flags").select("key, enabled, description").order("key");
  return (
    <ul className={styles.people}>
      {(data ?? []).map((f) => (
        <li key={f.key} className={styles.person} style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <div className={styles.personName}>{f.description || f.key}</div>
            <div className={styles.personMeta}>{f.enabled ? "On" : "Off"}</div>
          </div>
          <AdminButton
            label={f.enabled ? "Turn off" : "Turn on"}
            confirmLabel={f.enabled ? "Turn off" : "Turn on"}
            run={setFlag.bind(null, f.key, !f.enabled)}
          />
        </li>
      ))}
    </ul>
  );
}

export default function FlagsPage() {
  return (
    <>
      <h1>Features</h1>
      <p className={styles.lead}>Switch features on or off for everyone, without an app update.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Flags />
      </Suspense>
    </>
  );
}
