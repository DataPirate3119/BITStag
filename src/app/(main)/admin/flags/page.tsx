import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminButton } from "@/components/admin/AdminButton";
import styles from "@/components/linking/linking.module.css";
import { createClient } from "@/lib/supabase/server";
import { buildRecapPreview, setFlag } from "../admin-actions";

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
      <section className={styles.section} aria-labelledby="recap-heading">
        <h2 id="recap-heading">Year-in-links recap</h2>
        <p className="field-hint">
          Recaps are built automatically at 11:30 pm on the academic-year end and everyone with links is told. To check how they look
          before then, build this year&apos;s recap so far. It&apos;s marked &ldquo;so far&rdquo;, nobody is notified, and the year-end run
          replaces it.
        </p>
        <AdminButton label="Build recap so far" confirmLabel="Build now" run={buildRecapPreview} />
      </section>
    </>
  );
}
