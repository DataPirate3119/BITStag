import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FestForm } from "@/components/admin/FestForm";
import styles from "@/components/linking/linking.module.css";
import { isoToIstLocal } from "@/lib/boards";
import type { FestConfig } from "@/lib/fest";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Fest mode" };

async function Fest() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_fest_config");
  if (error) console.error("[admin] admin_fest_config failed", error);
  const c = data as FestConfig | null;
  if (!c) return <p className="error-text">Only the admin can set up fest mode.</p>;
  return (
    <>
      <p>
        {c.active
          ? `A fest is on now. ${c.badges} ${c.badges === 1 ? "person shows" : "people show"} the badge.`
          : c.flag
            ? "Fest mode is switched on, but no fest is running right now."
            : "Fest mode is switched off, so nobody sees the theme or badge even during the dates below."}{" "}
        {!c.flag && <Link href="/admin/flags">Turn it on in Features</Link>}
      </p>
      <FestForm
        initial={{
          starts: c.starts_at ? isoToIstLocal(c.starts_at) : "",
          ends: c.ends_at ? isoToIstLocal(c.ends_at) : "",
          tagline: c.tagline ?? "",
          banner: c.banner ?? "",
          badge: c.badge_label ?? "",
          primary: c.primary ?? "",
          accent: c.accent ?? "",
        }}
      />
    </>
  );
}

export default function FestPage() {
  return (
    <>
      <h1>Fest mode</h1>
      <p className={styles.lead}>
        Set the dates, a tagline and colours. While the fest runs, everyone sees the theme and can show an &ldquo;I&apos;m here&rdquo;
        badge, which disappears when it ends.
      </p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Fest />
      </Suspense>
    </>
  );
}
