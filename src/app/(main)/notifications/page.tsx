import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/components/chat/chat.module.css";
import { MarkNotificationsRead } from "@/components/chat/MarkNotificationsRead";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Notifications" };

type Item = {
  id: string;
  kind: string;
  created_at: string;
  read: boolean;
  payload: Record<string, unknown>;
  actor: { id: string; name: string | null } | null;
};

function describe(n: Item): { text: string; href: string } {
  const who = n.actor?.name ?? "Someone";
  const from = (n.payload.from ?? n.payload.user_id) as string | undefined;
  switch (n.kind) {
    case "message":
      return { text: `${who} sent you a message`, href: from ? `/chats/${from}` : "/chats" };
    case "new_link":
      return { text: `${who} linked with you`, href: from ? `/u/${from}` : "/links" };
    case "code_auto_rotated":
      return { text: "Someone kept entering wrong codes for you, so your BITStag code was changed.", href: "/tag" };
    case "wingtag_auto_rotated":
      return { text: "Too many wrong Wingtag tries, so your wing's Wingtag was refreshed.", href: "/wing" };
    case "new_report":
      return { text: "A new report is waiting for review.", href: "/admin" };
    case "id_check_needed":
      return { text: "A sign-up didn't match the student list and needs a check.", href: "/admin/verification" };
    case "announcement":
      return {
        text: `${String(n.payload.board_name ?? "A board you follow")}: ${String(n.payload.title ?? "new announcement")}`,
        href: n.payload.board_id ? `/boards/${n.payload.board_id}` : "/boards",
      };
    case "new_coordinator":
      return {
        text: `${who} is now a coordinator of ${String(n.payload.board_name ?? "your board")}.`,
        href: n.payload.board_id ? `/boards/${n.payload.board_id}/manage` : "/boards",
      };
    case "board_key_disabled":
      return { text: `The secret key for ${String(n.payload.board_name ?? "a board")} had too many wrong tries and was disabled.`, href: "/admin/boards" };
    case "board_without_coordinator":
      return { text: "A board lost its only coordinator.", href: "/admin" };
    case "intro_request":
      return { text: n.payload.role === "target" ? `${who} would like to meet you.` : `${who} asked you for an introduction.`, href: "/intros" };
    case "intro_accepted":
      return { text: `${who} accepted your introduction. You're now linked.`, href: from ? `/u/${from}` : "/intros" };
    case "intro_not_accepted":
      return { text: "Your introduction request was not accepted.", href: "/intros" };
    case "board_chat":
      return {
        text: `New messages in the ${n.payload.channel === "coordinators" ? "coordinators" : "member"} chat of ${String(n.payload.board_name ?? "a board")}.`,
        href: n.payload.board_id ? `/boards/${n.payload.board_id}/chat${n.payload.channel === "coordinators" ? "?c=coordinators" : ""}` : "/boards",
      };
    case "event_reminder":
    case "event_updated":
    case "event_cancelled": {
      const title = String(n.payload.title ?? "An event");
      const verb = n.kind === "event_reminder" ? "starts within the hour" : n.kind === "event_updated" ? "was changed" : "was cancelled";
      return { text: `${title} ${verb}.`, href: n.payload.event_id ? `/events/${n.payload.event_id}` : "/boards" };
    }
    case "checkin":
      return { text: `${who} is at ${String(n.payload.place ?? "a campus spot")} and open to meet.`, href: "/" };
    case "fest_update":
      return { text: `Fest: ${String(n.payload.tagline ?? "fest mode is on. Show you're here.")}`, href: "/" };
    case "recap_ready":
      return { text: "Your year in links is ready. Only you can see it.", href: "/recap" };
    case "wanted_interest":
      return { text: `${who} is interested in your Wanted post.`, href: "/wanted" };
    case "wanted_accepted":
      return { text: `${who} accepted your interest in their Wanted post. You're now linked.`, href: from ? `/u/${from}` : "/wanted" };
    default:
      return { text: "You have a new notification.", href: "/notifications" };
  }
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

async function Feed() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_notifications", { p_limit: 50 });
  if (error) throw new Error("Could not load notifications");
  const items = (data ?? []) as Item[];
  const unread = items.some((n) => !n.read && n.kind !== "message");

  return (
    <>
      {unread && <MarkNotificationsRead />}
      {items.length === 0 ? (
        <p className="field-hint" style={{ marginTop: "var(--space-4)" }}>
          Nothing yet. New links, messages and alerts show up here.
        </p>
      ) : (
        <ul className={styles.list}>
          {items.map((n) => {
            const d = describe(n);
            return (
              <li key={n.id}>
                <Link href={d.href} className={`${styles.item} ${n.read ? "" : styles.itemNew}`}>
                  <span>{d.text}</span>
                  <span className={styles.when}>{when(n.created_at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function NotificationsPage() {
  return (
    <>
      <h1>Notifications</h1>
      <p className="field-hint">
        Choose what reaches your phone in <Link href="/settings#notifications">Settings</Link>.
      </p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Feed />
      </Suspense>
    </>
  );
}
