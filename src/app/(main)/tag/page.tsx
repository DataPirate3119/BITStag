import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CodeStub } from "@/components/linking/CodeStub";
import { SettingSwitch } from "@/components/linking/SettingSwitch";
import styles from "@/components/linking/linking.module.css";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My BITStag" };

async function MyTag() {
  const me = await requireOnboarded();
  const supabase = await createClient();
  const [{ data: code }, { data: settings }, { data: wing }] = await Promise.all([
    supabase.rpc("my_code"),
    supabase.from("profiles").select("rotate_code_on_link").eq("id", me.id).single(),
    supabase.rpc("my_wing"),
  ]);
  const c = code as { code: string } | null;
  const w = wing as { id: string; name: string } | null;

  return (
    <>
      <h1>My BITStag</h1>
      <p className={styles.lead}>
        Met someone? Show them this, or scan theirs. A link lets you both see each other&apos;s Linked only details.
      </p>

      {c ? (
        <CodeStub
          kind="person"
          id={me.id}
          initialCode={c.code}
          label="Your BITStag code"
          hint="Only you can see this. Links you already have stay when you refresh."
          qrCaption="Let them scan this with their phone camera or the Scan button in BITStag."
        />
      ) : (
        <p className="error-text">Your code isn&apos;t available right now. Try again in a moment.</p>
      )}

      <div className={styles.row}>
        <Link href="/scan" className="btn btn-primary">
          Scan a QR
        </Link>
        <Link href="/search" className="btn btn-quiet">
          Enter someone&apos;s code
        </Link>
        <Link href="/tag/card" className="btn btn-quiet">
          Share as an image
        </Link>
      </div>
      <p className="field-hint" style={{ marginTop: "var(--space-2)" }}>
        To use a code, find the person in Search first, then tap Link on their profile.
      </p>

      <section className={styles.section}>
        <h2>Your wing</h2>
        {w ? (
          <p>
            You&apos;re in <strong>{w.name}</strong>. <Link href="/wing">Show the Wingtag</Link>
          </p>
        ) : (
          <p>
            Join your wing so wingies can find you. <Link href="/wing">Find your wing</Link>
          </p>
        )}
      </section>

      <section className={styles.section}>
        <h2>Settings</h2>
        <SettingSwitch
          setting="rotateOnLink"
          value={Boolean(settings?.rotate_code_on_link)}
          title="New code after every link"
          description="Your code changes each time someone links with it, so a code you showed once can't be reused."
        />
      </section>
    </>
  );
}

export default function TagPage() {
  return (
    <Suspense fallback={<p className="field-hint">Fetching your tag…</p>}>
      <MyTag />
    </Suspense>
  );
}
