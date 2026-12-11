import Link from "next/link";
import styles from "./linking.module.css";

export function PersonRow({
  id,
  name,
  photoUrl,
  meta,
  note,
  aside,
}: {
  id: string;
  name: string | null;
  photoUrl: string | null;
  meta?: string | null;
  note?: string | null;
  aside?: React.ReactNode;
}) {
  const shown = name ?? "Name hidden";
  const initials = shown
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <li className={styles.person}>
      <span className={styles.mini} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        {photoUrl ? <img src={photoUrl} alt="" /> : initials}
      </span>
      <Link href={`/u/${id}`}>
        <div className={styles.personName}>{shown}</div>
        {meta && <div className={styles.personMeta}>{meta}</div>}
        {note && <div className={styles.note}>{note}</div>}
      </Link>
      {aside ?? <span />}
    </li>
  );
}
