import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DuneScene } from "@/components/scene/DuneScene";
import { getMyProfile, noProfileRedirect } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "./OnboardingForm";
import styles from "./onboarding.module.css";

export const metadata: Metadata = { title: "Welcome" };

async function Onboarding() {
  const profile = await getMyProfile();
  if (!profile) redirect(await noProfileRedirect());
  if (profile.onboarded_at) redirect("/");
  const supabase = await createClient();
  const { data: branches } = await supabase.from("branches").select("code, name").order("sort_order");
  return <OnboardingForm defaultName={profile.display_name} branches={branches ?? []} />;
}

export default function OnboardingPage() {
  return (
    <main className={styles.page}>
      <div className={styles.hero}>
        <DuneScene />
      </div>
      <div className={styles.body}>
        <h1>Welcome to the bhawan.</h1>
        <p className={styles.lede}>Three quick things and you&apos;re in. Everything else on your profile is optional.</p>
        <Suspense fallback={<p className="field-hint">Loading…</p>}>
          <Onboarding />
        </Suspense>
      </div>
    </main>
  );
}
