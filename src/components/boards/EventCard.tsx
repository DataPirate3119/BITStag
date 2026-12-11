import Link from "next/link";
import { type BoardEvent, formatEventTime } from "@/lib/boards";
import styles from "./boards.module.css";

const IST = "Asia/Kolkata";

/** One event as a ticket stub: the date on the left, details on the right. */
export function EventCard({ e, boardName }: { e: BoardEvent; boardName?: string }) {
  const d = new Date(e.starts_at);
  const day = d.toLocaleDateString("en-IN", { day: "numeric", timeZone: IST });
  const month = d.toLocaleDateString("en-IN", { month: "short", timeZone: IST });
  const counts = [e.going ? `${e.going} going` : null, e.maybe ? `${e.maybe} maybe` : null].filter(Boolean).join(", ");
  const mine = e.my_rsvp === "going" ? "You're going" : e.my_rsvp === "maybe" ? "You said maybe" : null;
  return (
    <li className={`${styles.event} ${e.cancelled ? styles.cancelled : ""}`}>
      <div className={styles.eventDate} aria-hidden="true">
        <strong>{day}</strong>
        <span>{month}</span>
      </div>
      <Link href={`/events/${e.id}`} className={styles.eventBody}>
        <span className={styles.eventTitle}>{e.title}</span>
        <span className={styles.cardMeta}>
          {e.cancelled ? "Cancelled. " : ""}
          {boardName ? `${boardName}, ` : ""}
          {formatEventTime(e.starts_at, e.ends_at)}
          {e.place ? `, ${e.place}` : ""}
        </span>
        {(counts || mine) && <span className={styles.cardMeta}>{[mine, counts].filter(Boolean).join(". ")}</span>}
      </Link>
    </li>
  );
}
