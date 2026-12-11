import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { ChatMessage } from "@/app/(main)/chat-actions";
import { Thread } from "@/components/chat/Thread";
import styles from "@/components/chat/chat.module.css";
import { Avatar } from "@/components/graph/Avatar";
import { signAvatars } from "@/lib/avatars";
import { isUuid } from "@/lib/linking";
import { displayName, type PublicProfile } from "@/lib/public-profile";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Chat" };

function Unavailable() {
  return (
    <>
      <h1>Chat</h1>
      <p>
        This chat isn&apos;t available. You can only message people you&apos;re linked with.{" "}
        <Link href="/chats">Back to chats</Link>
      </p>
    </>
  );
}

async function ChatBody({ params }: { params: PageProps<"/chats/[id]">["params"] }) {
  const me = await requireOnboarded();
  const id = (await params).id.toLowerCase();
  if (!isUuid(id)) return <Unavailable />;
  if (id === me.id) redirect("/chats");

  const supabase = await createClient();
  const [a, b] = me.id < id ? [me.id, id] : [id, me.id];
  const [{ data: p }, { data: rel }, { data: msgs, error }] = await Promise.all([
    supabase.rpc("get_profile", { p_user: id }),
    supabase.rpc("relation_details", { p_user: id }),
    supabase
      .from("direct_messages")
      .select("id, sender_id, body, created_at, read_at")
      .eq("user_a", a)
      .eq("user_b", b)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const them = p as PublicProfile | null;
  if (error) throw new Error("Could not load this chat");
  if (!them || !(rel as { link: unknown } | null)?.link) return <Unavailable />;

  const urls = await signAvatars([them.photo_path]);
  const name = displayName(them.name);
  const initial = ((msgs ?? []) as ChatMessage[]).reverse();

  return (
    <div className={styles.thread}>
      <div className={styles.head}>
        <Link href="/chats" aria-label="Back to chats" style={{ fontWeight: 400 }}>
          ←
        </Link>
        <Avatar name={name} url={them.photo_path ? (urls.get(them.photo_path) ?? null) : null} />
        <Link href={`/u/${id}`}>{name}</Link>
      </div>
      <Thread me={me.id} other={id} otherName={name} initial={initial} />
    </div>
  );
}

export default function ChatPage({ params }: PageProps<"/chats/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Opening chat…</p>}>
      <ChatBody params={params} />
    </Suspense>
  );
}
