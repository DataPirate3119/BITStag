import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RelationPanel, type Relation } from "@/components/linking/RelationPanel";
import { ProfileView } from "@/components/profile/ProfileView";
import { signAvatars } from "@/lib/avatars";
import type { PublicProfile } from "@/lib/public-profile";
import { firstName, requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Unavailable() {
  return (
    <section style={{ padding: "var(--space-8) 0", display: "grid", gap: "var(--space-3)" }}>
      <h1>Profile not available</h1>
      <p>This person may have left BITStag, or their profile isn&apos;t visible to you.</p>
      <p>
        <Link href="/search">Search for someone else</Link>
      </p>
    </section>
  );
}

async function Profile({ params }: { params: PageProps<"/u/[id]">["params"] }) {
  await requireOnboarded();
  const { id } = await params;
  if (!UUID.test(id)) return <Unavailable />;
  const supabase = await createClient();
  const [{ data }, { data: relData }] = await Promise.all([
    supabase.rpc("get_profile", { p_user: id }),
    supabase.rpc("relation_details", { p_user: id }),
  ]);
  const profile = data as PublicProfile | null;
  if (!profile) return <Unavailable />;
  const rel = relData as Relation | { relation: "self" } | null;
  const urls = await signAvatars([profile.photo_path]);
  return (
    <ProfileView
      p={profile}
      photoUrl={profile.photo_path ? (urls.get(profile.photo_path) ?? null) : null}
      actions={
        rel && rel.relation !== "self" ? (
          <RelationPanel userId={profile.id} name={profile.name ? firstName(profile.name) : "them"} rel={rel as Relation} />
        ) : undefined
      }
    />
  );
}

export default function UserPage({ params }: PageProps<"/u/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint" style={{ padding: "var(--space-8) 0" }}>Loading…</p>}>
      <Profile params={params} />
    </Suspense>
  );
}
