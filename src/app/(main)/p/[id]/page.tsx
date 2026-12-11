import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PostControls } from "@/components/posts/PostControls";
import { PostPrint } from "@/components/posts/PostPrint";
import { signAvatars, signPostPhotos } from "@/lib/avatars";
import { isUuid } from "@/lib/linking";
import type { Post } from "@/lib/posts";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Post" };

async function PostBody({ params }: { params: PageProps<"/p/[id]">["params"] }) {
  await requireOnboarded();
  const id = (await params).id.toLowerCase();
  const supabase = await createClient();
  const { data } = isUuid(id) ? await supabase.rpc("get_post", { p_post: id }) : { data: null };
  const post = data as Post | null;
  if (!post) {
    return (
      <p>
        This post isn&apos;t available. It may have been deleted, or it&apos;s only for people linked with its author.{" "}
        <Link href="/">Back home</Link>
      </p>
    );
  }
  const [photos, avatars] = await Promise.all([signPostPhotos([post.image_path]), signAvatars([post.author.photo_path])]);
  const name = post.author.name ?? "Someone on campus";
  return (
    <>
      <PostPrint
        post={post}
        photoUrl={photos.get(post.image_path) ?? null}
        avatarUrl={post.author.photo_path ? (avatars.get(post.author.photo_path) ?? null) : null}
      />
      <PostControls
        id={post.id}
        mine={post.is_mine}
        caption={post.caption}
        visibility={post.visibility}
        authorName={name}
        backHref={`/u/${post.author.id}`}
      />
    </>
  );
}

export default function PostPage({ params }: PageProps<"/p/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading post…</p>}>
      <PostBody params={params} />
    </Suspense>
  );
}
