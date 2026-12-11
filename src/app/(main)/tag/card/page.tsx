import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { myLiveCode } from "@/app/(main)/share-actions";
import { CardMaker } from "@/components/share/CardMaker";
import { signAvatars } from "@/lib/avatars";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Share your BITStag" };

type Card = { id: string; verified: boolean; name: string | null; photo_path: string | null; branch: string | null; open_to: string[] };

async function Maker() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_share_card");
  if (error) console.error("[share] my_share_card failed", error);
  const c = data as Card | null;
  if (!c) return <p className="error-text">Couldn&apos;t load your card. Refresh to try again.</p>;
  const urls = await signAvatars([c.photo_path]);
  return (
    <>
      {!c.name && (
        <p className="field-hint">
          Your name is set to Linked only, so the card says &ldquo;A BITSian&rdquo;. Change it in <Link href="/profile">your profile</Link>.
        </p>
      )}
      <CardMaker
        base={{ kind: "person", name: c.name ?? "A BITSian", branch: c.branch, chips: c.open_to, verified: c.verified }}
        photoUrl={c.photo_path ? (urls.get(c.photo_path) ?? null) : null}
        path={`/link/${c.id}`}
        codeHash="c"
        getCode={myLiveCode}
        codeLabel="Put my live code on the card"
        codeWarning="Anyone who has this image can link with you until you refresh your code on My BITStag. Share it only where you trust everyone who can see it."
        filename="bitstag-card.png"
      />
    </>
  );
}

export default function ShareCardPage() {
  return (
    <>
      <p>
        <Link href="/tag">Back to My BITStag</Link>
      </p>
      <h1>Share your BITStag</h1>
      <p className="field-hint">
        A card for your story, group chat or club poster. It shows only what&apos;s public on your profile. Scanning the QR opens your
        BITStag, and people still need your code to link.
      </p>
      <Suspense fallback={<p className="field-hint">Drawing your card…</p>}>
        <Maker />
      </Suspense>
    </>
  );
}
