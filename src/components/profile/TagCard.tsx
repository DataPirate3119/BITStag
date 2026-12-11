import styles from "./profile.module.css";

type Props = {
  name: string;
  photoUrl: string | null;
  branch: string | null;
  hostel: string | null;
  /** Pass null to show no badge (other people only see the verified tick). */
  verification: "self_asserted" | "verified" | "pending_review" | "mismatch" | null;
  children?: React.ReactNode;
  /** Fest "I'm here" label, shown only while a fest is on. */
  fest?: string | null;
};

const BADGE: Record<NonNullable<Props["verification"]>, { text: string; verified: boolean }> = {
  verified: { text: "Verified student", verified: true },
  self_asserted: { text: "ID not verified", verified: false },
  pending_review: { text: "ID check in progress", verified: false },
  mismatch: { text: "ID check in progress", verified: false },
};

export function TagCard({ name, photoUrl, branch, hostel, verification, children, fest }: Props) {
  const initials = (name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const badge = verification ? BADGE[verification] : null;
  return (
    <section className={styles.tag} aria-label="Your BITStag">
      <div>
        <div className={styles.avatar}>
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable */}
          {photoUrl ? <img src={photoUrl} alt="" /> : <span aria-hidden="true">{initials}</span>}
        </div>
        {children}
      </div>
      <div>
        <div className={styles.tagName}>{name}</div>
        {(branch || hostel) && <div className={styles.tagMeta}>{[branch, hostel].filter(Boolean).join(", ")}</div>}
        {badge && (
          <span className={`${styles.badge} ${badge.verified ? styles.badgeVerified : styles.badgePending}`}>
            {badge.text}
          </span>
        )}
        {fest && <span className={`${styles.badge} ${styles.badgeFest}`}>{fest}</span>}
      </div>
    </section>
  );
}
