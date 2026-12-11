import Link from "next/link";
import { type Announcement, formatWhen } from "@/lib/boards";
import styles from "./boards.module.css";

/** One announcement, pinned to the board. */
export function Notice({
  a,
  imageUrl,
  board,
  children,
}: {
  a: Announcement;
  imageUrl: string | null;
  board?: { id: string; name: string };
  children?: React.ReactNode;
}) {
  return (
    <li className={styles.notice}>
      <div className={styles.noticeFrom}>
        {board && (
          <>
            <Link href={`/boards/${board.id}`}>{board.name}</Link>,{" "}
          </>
        )}
        <time dateTime={a.created_at}>{formatWhen(a.created_at)}</time>
      </div>
      <h3>{a.title}</h3>
      <p className={styles.noticeBody}>{a.body}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
      {imageUrl && <img className={styles.noticeImage} src={imageUrl} alt="" loading="lazy" />}
      {children && <div className={styles.noticeFoot}>{children}</div>}
    </li>
  );
}
