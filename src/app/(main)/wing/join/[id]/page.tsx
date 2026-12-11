import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { JoinWingFromQr } from "@/components/linking/WingForms";
import styles from "@/components/linking/linking.module.css";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Join a wing" };

function Unavailable() {
  return (
    <section style={{ padding: "var(--space-8) 0", display: "grid", gap: "var(--space-3)" }}>
      <h1>This wing isn&apos;t available</h1>
      <p>
        It may have been merged into another wing. <Link href="/wing">See wings in your bhawan</Link>
      </p>
    </section>
  );
}

async function Join({ params }: { params: PageProps<"/wing/join/[id]">["params"] }) {
  const me = await requireOnboarded();
  const id = (await params).id.toLowerCase();
  if (!isUuid(id)) return <Unavailable />;
  const supabase = await createClient();
  const { data: wing } = await supabase
    .from("wings")
    .select("id, name, hostel_id, merged_into, hostels(name)")
    .eq("id", id)
    .maybeSingle();
  if (!wing || wing.merged_into) return <Unavailable />;
  const { data: mine } = await supabase.rpc("my_wing");
  const current = mine as { id: string; name: string } | null;
  if (current?.id === wing.id) {
    return (
      <>
        <h1>{wing.name}</h1>
        <p>
          You&apos;re already in this wing. <Link href="/wing">Open your wing</Link>
        </p>
      </>
    );
  }
  const hostelName = (wing.hostels as unknown as { name: string } | null)?.name ?? "";

  return (
    <>
      <h1>{wing.name}</h1>
      <p className={styles.lead}>A wing in {hostelName}.</p>
      {me.hostel_id !== wing.hostel_id ? (
        <p style={{ marginTop: "var(--space-4)" }}>
          You can only join wings in your own bhawan. If you&apos;ve moved, <Link href="/profile">update your bhawan</Link>{" "}
          first.
        </p>
      ) : (
        <JoinWingFromQr wingId={wing.id} wingName={wing.name} currentWing={current?.name ?? null} />
      )}
    </>
  );
}

export default function JoinWingPage({ params }: PageProps<"/wing/join/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Finding the wing…</p>}>
      <Join params={params} />
    </Suspense>
  );
}
