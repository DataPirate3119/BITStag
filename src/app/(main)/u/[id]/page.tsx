import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProfileLinks } from "@/components/graph/ProfileLinks";
import linking from "@/components/linking/linking.module.css";
import {
  RelationPanel,
  type Relation,
} from "@/components/linking/RelationPanel";
import { ProfileView } from "@/components/profile/ProfileView";
import { signAvatars } from "@/lib/avatars";
import type { ProfileLinks as LinksData } from "@/lib/graph";
import type { PublicProfile } from "@/lib/public-profile";
import { firstName, requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Unavailable() {
  return (
    <section
      style={{
        padding: "var(--space-8) 0",
        display: "grid",
        gap: "var(--space-3)",
      }}
    >
      <h1>Profile not available</h1>
      <p>
        This person may have left BITStag, or their profile isn&apos;t visible
        to you.
      </p>
      <p>
        <Link href="/search">Search for someone else</Link>
      </p>
    </section>
  );
}

const LINKS_PAGE = 30;

async function Profile({
  params,
  searchParams,
}: {
  params: PageProps<"/u/[id]">["params"];
  searchParams: PageProps<"/u/[id]">["searchParams"];
}) {
  const me = await requireOnboarded();
  const { id } = await params;
  if (!UUID.test(id)) return <Unavailable />;
  const sp = await searchParams;
  const lp = Math.max(0, Math.min(100, Number(sp.lp) || 0));
  const supabase = await createClient();
  const [{ data }, { data: relData }, { data: linksData }] = await Promise.all([
    supabase.rpc("get_profile", { p_user: id }),
    supabase.rpc("relation_details", { p_user: id }),
    supabase.rpc("profile_links", {
      p_user: id,
      p_limit: LINKS_PAGE,
      p_offset: lp * LINKS_PAGE,
    }),
  ]);
  const profile = data as PublicProfile | null;
  if (!profile) return <Unavailable />;
  const rel = relData as Relation | { relation: "self" } | null;
  const links = linksData as LinksData | null;
  const listed = links && !links.hidden ? links.items : [];
  const urls = await signAvatars([
    profile.photo_path,
    ...listed.map((p) => p.photo_path),
  ]);
  const isMe = profile.id === me.id;
  const who = profile.name ? firstName(profile.name) : "This person";
  return (
    <>
      <ProfileView
        p={profile}
        photoUrl={
          profile.photo_path ? (urls.get(profile.photo_path) ?? null) : null
        }
        actions={
          rel && rel.relation !== "self" ? (
            <RelationPanel
              userId={profile.id}
              name={profile.name ? firstName(profile.name) : "them"}
              rel={rel as Relation}
            />
          ) : undefined
        }
      />
      {!isMe && (
        <section className={linking.section}>
          <h2>How you&apos;re connected</h2>
          <p>
            <Link href={`/links/finder?to=${profile.id}`}>
              Find the chain of links between you and {who}
            </Link>
          </p>
        </section>
      )}
      {links && (
        <ProfileLinks
          userId={profile.id}
          name={isMe ? "You" : who}
          data={links}
          urls={urls}
          page={lp}
          pageSize={LINKS_PAGE}
        />
      )}
    </>
  );
}

export default function UserPage({
  params,
  searchParams,
}: PageProps<"/u/[id]">) {
  return (
    <Suspense
      fallback={
        <p className="field-hint" style={{ padding: "var(--space-8) 0" }}>
          Loading…
        </p>
      }
    >
      <Profile params={params} searchParams={searchParams} />
    </Suspense>
  );
}
