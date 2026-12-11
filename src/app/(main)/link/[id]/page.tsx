import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LinkForm } from "@/components/linking/LinkForm";
import { TagCard } from "@/components/profile/TagCard";
import { signAvatars } from "@/lib/avatars";
import { isUuid } from "@/lib/linking";
import { displayName, type PublicProfile } from "@/lib/public-profile";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Link" };

function Unavailable() {
  return (
    <section style={{ padding: "var(--space-8) 0", display: "grid", gap: "var(--space-3)" }}>
      <h1>You can&apos;t link with this person</h1>
      <p>They may have left BITStag, or this link isn&apos;t available to you.</p>
      <p>
        <Link href="/search">Search for someone else</Link>
      </p>
    </section>
  );
}

async function LinkBody({ params }: { params: PageProps<"/link/[id]">["params"] }) {
  const me = await requireOnboarded();
  const id = (await params).id.toLowerCase();
  if (!isUuid(id)) return <Unavailable />;
  if (id === me.id) redirect("/tag");

  const supabase = await createClient();
  const [{ data: p }, { data: rel }] = await Promise.all([
    supabase.rpc("get_profile", { p_user: id }),
    supabase.rpc("relation_details", { p_user: id }),
  ]);
  const them = p as PublicProfile | null;
  if (!them || !rel) return <Unavailable />;

  const urls = await signAvatars([them.photo_path, me.photo_path]);
  const themPerson = {
    name: displayName(them.name),
    photoUrl: them.photo_path ? (urls.get(them.photo_path) ?? null) : null,
  };
  const mePerson = { name: me.display_name, photoUrl: me.photo_path ? (urls.get(me.photo_path) ?? null) : null };

  return (
    <>
      <TagCard
        name={themPerson.name}
        photoUrl={themPerson.photoUrl}
        branch={them.branch?.name ?? null}
        hostel={them.hostel?.name ?? null}
        verification={them.verified ? "verified" : null}
      />
      {(rel as { link: unknown }).link ? (
        <p>
          You&apos;re already linked. <Link href={`/u/${id}`}>Open their profile</Link>
        </p>
      ) : (
        <LinkForm targetId={id} me={mePerson} them={themPerson} />
      )}
    </>
  );
}

export default function LinkPage({ params }: PageProps<"/link/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Looking them up…</p>}>
      <LinkBody params={params} />
    </Suspense>
  );
}
