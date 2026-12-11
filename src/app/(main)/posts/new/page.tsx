import type { Metadata } from "next";
import { Suspense } from "react";
import { NewPostForm } from "@/components/posts/NewPostForm";
import { requireOnboarded } from "@/lib/session";

export const metadata: Metadata = { title: "New post" };

async function Body() {
  const me = await requireOnboarded();
  return <NewPostForm userId={me.id} />;
}

export default function NewPostPage() {
  return (
    <>
      <h1>New post</h1>
      <p className="field-hint">One photo and a caption. Posts show on your profile, and on Home for people you&apos;re linked with.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Body />
      </Suspense>
    </>
  );
}
