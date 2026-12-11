import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PostGrid } from "@/components/posts/PostGrid";
import type { Post } from "@/lib/posts";
import { ProfileLinks } from "@/components/graph/ProfileLinks";
import linking from "@/components/linking/linking.module.css";
import {
  RelationPanel,
  type Relation,
} from "@/components/linking/RelationPanel";
import boardStyles from "@/components/boards/boards.module.css";
import { ProfileView } from "@/components/profile/ProfileView";
import type { FestState } from "@/lib/fest";
import { signAvatars, signPostPhotos } from "@/lib/avatars";
import type { ProfileLinks as LinksData } from "@/lib/graph";
import type { PublicProfile } from "@/lib/public-profile";
import { firstName, requireOnboarded } from "@/lib/session";
import type { ProfileBoardRole } from "@/lib/boards";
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
const POSTS_PAGE = 30;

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
  const pb =
    typeof sp.pb === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}:\d{2}|Z)$/.test(sp.pb)
      ? sp.pb
      : null;
  const supabase = await createClient();
  const [{ data }, { data: relData }, { data: linksData }, { data: postData }, { data: roleData }] = await Promise.all([
    supabase.rpc("get_profile", { p_user: id }),
    supabase.rpc("relation_details", { p_user: id }),
    supabase.rpc("profile_links", {
      p_user: id,
      p_limit: LINKS_PAGE,
      p_offset: lp * LINKS_PAGE,
    }),
    supabase.rpc("list_posts", { p_user: id, p_before: pb, p_limit: POSTS_PAGE + 1 }),
    supabase.rpc("profile_board_roles", { p_user: id }),
  ]);
  const [{ data: festShown }, { data: festData }, { data: badgeData }] = await Promise.all([
    supabase.rpc("fest_badge_shown", { p_user: id }),
    supabase.rpc("fest_state"),
    supabase.rpc("profile_badges", { p_user: id }),
  ]);
  const badges = (badgeData ?? []) as { id: string; name: string; description: string }[];
  const fest = festData as FestState | null;
  const festLabel = festShown === true && fest?.active ? fest.badge_label : null;
  const boardRoles = (roleData ?? []) as ProfileBoardRole[];
  const allPosts = (postData ?? []) as Post[];
  const posts = allPosts.slice(0, POSTS_PAGE);
  const olderPosts = allPosts.length > POSTS_PAGE ? posts[posts.length - 1].created_at : null;
  const postUrls = await signPostPhotos(posts.map((p) => p.image_path));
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
        fest={festLabel}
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
      {badges.length > 0 && (
        <section className={linking.section} aria-labelledby="badges-heading">
          <h2 id="badges-heading">Badges</h2>
          <ul className={boardStyles.roleList}>
            {badges.map((b) => (
              <li key={b.id}>
                <span className={boardStyles.roleChip} title={b.description}>
                  {b.name}
                </span>{" "}
                {b.description}
              </li>
            ))}
          </ul>
          {isMe && (
            <p className="field-hint">
              You chose to show these. <Link href="/badges">Change which badges show</Link>
            </p>
          )}
        </section>
      )}
      {boardRoles.length > 0 && (
        <section className={linking.section} aria-labelledby="roles-heading">
          <h2 id="roles-heading">Verified roles</h2>
          <ul className={boardStyles.roleList}>
            {boardRoles.map((r) => (
              <li key={`${r.board_id}-${r.title}`}>
                <span className={boardStyles.roleChip}>{r.title}</span>{" "}
                <Link href={`/boards/${r.board_id}`}>{r.board}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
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
      {(posts.length > 0 || isMe || pb) && (
        <section className={linking.section} aria-labelledby="posts-heading">
          <h2 id="posts-heading">Posts</h2>
          {isMe && (
            <p>
              <Link href="/posts/new" className="btn btn-primary btn-small">
                New post
              </Link>
            </p>
          )}
          {posts.length === 0 ? (
            <p className="field-hint">{isMe ? "You haven't shared anything yet." : "No more posts."}</p>
          ) : (
            <PostGrid posts={posts} urls={postUrls} />
          )}
          {(olderPosts || pb) && (
            <p style={{ marginTop: "var(--space-3)" }}>
              {pb && <Link href={`/u/${profile.id}`}>Newest posts</Link>}
              {pb && olderPosts && " | "}
              {olderPosts && <Link href={`/u/${profile.id}?pb=${encodeURIComponent(olderPosts)}`}>Older posts</Link>}
            </p>
          )}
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
