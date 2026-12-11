import Link from "next/link";
import { Suspense } from "react";
import { NudgeCard } from "@/components/NudgeCard";
import { firstName, requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import styles from "./home.module.css";

async function Home() {
  const profile = await requireOnboarded();
  const supabase = await createClient();
  const { data: nudge } = await supabase.rpc("next_profile_nudge");

  return (
    <>
      <h1 className={styles.hello}>Hi, {firstName(profile.display_name)}.</h1>

      {profile.id_verification === "pending_review" && (
        <p className={styles.notice}>
          We&apos;re checking your Student ID against the institute list. You can use BITStag in the meantime; your
          profile shows &ldquo;ID check in progress&rdquo; until it&apos;s done.
        </p>
      )}

      {typeof nudge === "string" && <NudgeCard nudgeKey={nudge} />}

      <section className={styles.next}>
        <h2>What&apos;s next</h2>
        <p>
          <Link href="/search">Find people</Link> by name, branch, bhawan or club. Your BITStag code and linking
          arrive in the next update. Meanwhile, make your <Link href="/profile">profile</Link> look like you.
        </p>
      </section>
    </>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Home />
    </Suspense>
  );
}
