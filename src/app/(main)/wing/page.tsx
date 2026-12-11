import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CodeStub } from "@/components/linking/CodeStub";
import { PersonRow } from "@/components/linking/PersonRow";
import { CreateWingForm, JoinWingForm, LeaveWingButton } from "@/components/linking/WingForms";
import styles from "@/components/linking/linking.module.css";
import { signAvatars } from "@/lib/avatars";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Wing" };

type MyWing = { id: string; name: string; hostel: { id: string; name: string }; code: string; member_count: number };
type Member = { id: string; name: string | null; photo_path: string | null; branch_code: string | null; is_me: boolean; linked: boolean };

async function Wing() {
  const me = await requireOnboarded();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_wing");
  const wing = data as MyWing | null;

  if (wing) {
    const { data: rows } = await supabase.rpc("wing_members_visible", { p_wing: wing.id });
    const members = (rows ?? []) as Member[];
    const urls = await signAvatars(members.map((m) => m.photo_path));
    const hidden = wing.member_count - members.length;
    return (
      <>
        <h1>{wing.name}</h1>
        <p className={styles.lead}>
          {wing.hostel.name}, {wing.member_count} {wing.member_count === 1 ? "wingie" : "wingies"}
        </p>
        <CodeStub
          kind="wing"
          id={wing.id}
          initialCode={wing.code}
          label="Wingtag"
          hint="Only wingies see this. Refreshing never removes anyone."
          qrCaption="Wingmates scan this to join. Being wingies isn't a link: Linked only details stay private."
        />
        <section className={styles.section}>
          <h2>Wingies</h2>
          <ul className={styles.people}>
            {members.map((m) => (
              <PersonRow
                key={m.id}
                id={m.id}
                name={m.is_me ? `${m.name ?? me.display_name} (you)` : m.name}
                photoUrl={m.photo_path ? (urls.get(m.photo_path) ?? null) : null}
                meta={m.branch_code}
                aside={m.linked ? <span className={`${styles.pill} ${styles.pillAccent}`}>Linked</span> : undefined}
              />
            ))}
          </ul>
          {hidden > 0 && (
            <p className="field-hint" style={{ marginTop: "var(--space-3)" }}>
              {hidden} more {hidden === 1 ? "wingie isn't" : "wingies aren't"} shown here because of their privacy settings.
            </p>
          )}
        </section>
        <section className={styles.section}>
          <LeaveWingButton wingName={wing.name} />
        </section>
      </>
    );
  }

  if (!me.hostel_id) {
    return (
      <>
        <h1>Your wing</h1>
        <p>
          Wings live inside a bhawan. <Link href="/profile">Add your bhawan</Link> first, then come back to join your
          wing.
        </p>
      </>
    );
  }

  const [{ data: hostel }, { data: wings }] = await Promise.all([
    supabase.from("hostels").select("name").eq("id", me.hostel_id).single(),
    supabase.from("wings").select("id, name").eq("hostel_id", me.hostel_id).is("merged_into", null).order("name"),
  ]);
  const hostelName = hostel?.name ?? "your bhawan";

  return (
    <>
      <h1>Your wing</h1>
      <p className={styles.lead}>
        Join your wing in {hostelName} with its Wingtag. Wingies show up on each other&apos;s profiles and count as a
        connection, but they don&apos;t see your Linked only details unless you link too.
      </p>
      {wings && wings.length > 0 ? (
        <JoinWingForm wings={wings} />
      ) : (
        <p style={{ marginTop: "var(--space-4)" }}>No wings in {hostelName} yet. Start yours below.</p>
      )}
      <p style={{ marginTop: "var(--space-4)" }}>
        <Link href="/scan">Scan a wing QR instead</Link>
      </p>
      <section className={styles.section}>
        <h2>Can&apos;t find your wing?</h2>
        <CreateWingForm hostelName={hostelName} />
      </section>
    </>
  );
}

export default function WingPage() {
  return (
    <Suspense fallback={<p className="field-hint">Walking down the corridor…</p>}>
      <Wing />
    </Suspense>
  );
}
