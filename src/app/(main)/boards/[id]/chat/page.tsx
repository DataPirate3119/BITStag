import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BoardThread } from "@/components/boards/BoardThread";
import { ChatModeration, ChatNotifyToggle } from "@/components/boards/ChatSettings";
import styles from "@/components/boards/boards.module.css";
import type { BoardChatView } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Board chat" };

async function Chat({ params, searchParams }: { params: PageProps<"/boards/[id]/chat">["params"]; searchParams: PageProps<"/boards/[id]/chat">["searchParams"] }) {
  const me = await requireOnboarded();
  const id = (await params).id.toLowerCase();
  const channel = (await searchParams).c === "coordinators" ? "coordinators" : "general";
  if (!isUuid(id)) return <p>This chat isn&apos;t available.</p>;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("board_chat_load", { p_board: id, p_channel: channel, p_limit: 150 });
  if (error) console.error("[boards] board_chat_load failed", error);
  const view = data as BoardChatView | null;
  if (!view) {
    return (
      <p>
        This chat is only for the board&apos;s members{channel === "coordinators" ? " (coordinators channel: coordinators only)" : ""}, and
        only while board chat is switched on. <Link href={`/boards/${id}`}>Back to the board</Link>
      </p>
    );
  }
  const { data: mutes } = view.is_coordinator ? await supabase.rpc("board_mutes_list", { p_board: id }) : { data: null };

  return (
    <>
      <p style={{ margin: "0 0 var(--space-2)" }}>
        <Link href={`/boards/${id}`}>{view.board.name}</Link>
      </p>
      {view.is_coordinator && (
        <nav className={styles.segment} aria-label="Channel" style={{ marginBottom: "var(--space-3)" }}>
          <Link href={`/boards/${id}/chat`} className="btn btn-small" aria-current={channel === "general" ? "page" : undefined} style={{ fontWeight: channel === "general" ? 700 : 400 }}>
            General
          </Link>
          <Link
            href={`/boards/${id}/chat?c=coordinators`}
            className="btn btn-small"
            aria-current={channel === "coordinators" ? "page" : undefined}
            style={{ fontWeight: channel === "coordinators" ? 700 : 400 }}
          >
            Coordinators
          </Link>
        </nav>
      )}
      <BoardThread key={`${id}:${channel}`} me={me.id} view={view} />
      <div style={{ display: "grid", gap: "var(--space-3)", marginTop: "var(--space-3)" }}>
        <ChatNotifyToggle board={id} on={view.notify} />
        <p className="field-hint">
          Members of this board see each other&apos;s name and photo here. Being in the chat doesn&apos;t link you or let anyone message you
          directly. Messages are deleted after 90 days.
        </p>
        {view.is_coordinator && (
          <ChatModeration board={id} slow={view.slow_mode} announcementOnly={view.announcement_only} mutes={(mutes ?? []) as { id: string; name: string; until: string }[]} />
        )}
      </div>
    </>
  );
}

export default function BoardChatPage({ params, searchParams }: PageProps<"/boards/[id]/chat">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Chat params={params} searchParams={searchParams} />
    </Suspense>
  );
}
