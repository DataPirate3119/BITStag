import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import styles from "./main.module.css";

const CHAT = "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 3.5V17H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z";
const BELL =
  "M12 3a6 6 0 0 0-6 6v3.6L4.3 15.3A1 1 0 0 0 5.1 17h13.8a1 1 0 0 0 .8-1.7L18 12.6V9a6 6 0 0 0-6-6zm-2.2 15.5a2.3 2.3 0 0 0 4.4 0z";

function count(n: number) {
  return n > 99 ? "99+" : String(n);
}

function Icon({ href, label, path, n }: { href: string; label: string; path: string; n: number }) {
  return (
    <Link href={href} className={styles.iconLink} aria-label={n > 0 ? `${label}, ${n} unread` : label}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d={path} fill="currentColor" />
      </svg>
      {n > 0 && (
        <span className={styles.badge} aria-hidden="true">
          {count(n)}
        </span>
      )}
    </Link>
  );
}

/** Chats and notifications, with unread counts, in the top bar. */
export async function HeaderBadges() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("unread_counts");
  const c = (data ?? { messages: 0, notifications: 0 }) as { messages: number; notifications: number };
  return (
    <>
      <Icon href="/chats" label="Chats" path={CHAT} n={c.messages} />
      <Icon href="/notifications" label="Notifications" path={BELL} n={c.notifications} />
    </>
  );
}

export function HeaderBadgesFallback() {
  return (
    <>
      <Icon href="/chats" label="Chats" path={CHAT} n={0} />
      <Icon href="/notifications" label="Notifications" path={BELL} n={0} />
    </>
  );
}
