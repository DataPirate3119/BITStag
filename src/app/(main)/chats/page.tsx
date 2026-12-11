import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/components/chat/chat.module.css";
import { Avatar } from "@/components/graph/Avatar";
import { signAvatars } from "@/lib/avatars";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Chats" };

type ChatRow = {
  id: string;
  name: string;
  photo_path: string | null;
  last_body: string;
  last_at: string;
  last_from_me: boolean;
  unread: number;
};

function when(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const opts: Intl.DateTimeFormatOptions =
    now.getTime() - d.getTime() < 20 * 3600_000 ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short" };
  return d.toLocaleString("en-IN", { ...opts, timeZone: "Asia/Kolkata" });
}

async function Chats() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_chats");
  if (error) throw new Error("Could not load your chats");
  const rows = (data ?? []) as ChatRow[];
  const urls = await signAvatars(rows.map((r) => r.photo_path));

  if (rows.length === 0) {
    return (
      <p className="field-hint" style={{ marginTop: "var(--space-4)" }}>
        No chats yet. Open the profile of someone you&apos;re linked with and tap Message. Only linked people can message
        each other. <Link href="/links">See your links</Link>
      </p>
    );
  }

  return (
    <ul className={styles.list}>
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/chats/${r.id}`} className={styles.row}>
            <Avatar name={r.name} url={r.photo_path ? (urls.get(r.photo_path) ?? null) : null} />
            <span className={styles.rowText}>
              <span className={styles.rowName}>{r.name}</span>
              <span className={styles.rowLast}>
                {r.last_from_me ? "You: " : ""}
                {r.last_body}
              </span>
            </span>
            <span style={{ display: "grid", justifyItems: "end", gap: 4 }}>
              <span className="field-hint" style={{ fontSize: "0.8rem" }}>
                {when(r.last_at)}
              </span>
              {r.unread > 0 && (
                <span className={styles.unread} aria-label={`${r.unread} unread`}>
                  {r.unread > 99 ? "99+" : r.unread}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function ChatsPage() {
  return (
    <>
      <h1>Chats</h1>
      <Suspense fallback={<p className="field-hint">Loading chats…</p>}>
        <Chats />
      </Suspense>
    </>
  );
}
