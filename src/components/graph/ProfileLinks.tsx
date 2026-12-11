import Link from "next/link";
import { PersonRow } from "@/components/linking/PersonRow";
import styles from "@/components/linking/linking.module.css";
import type { ProfileLinks as Data } from "@/lib/graph";

/** Someone's public links list on their profile. */
export function ProfileLinks({
  userId,
  name,
  data,
  urls,
  page,
  pageSize,
}: {
  userId: string;
  name: string;
  data: Data;
  urls: Map<string, string>;
  page: number;
  pageSize: number;
}) {
  if (data.hidden) {
    return (
      <section className={styles.section}>
        <h2>Links</h2>
        <p className={styles.lead}>{name} keeps their links private.</p>
      </section>
    );
  }
  const items = data.items.slice(0, pageSize);
  const hasMore = data.count > (page + 1) * pageSize;
  return (
    <section className={styles.section} id="links">
      <h2>
        Links <span className={styles.pill}>{data.count}</span>
      </h2>
      {data.mutuals > 0 && (
        <p className={styles.lead}>
          {data.mutuals === 1
            ? "1 of them is linked with you too."
            : `${data.mutuals} of them are linked with you too.`}
        </p>
      )}
      {data.count === 0 ? (
        <p className={styles.lead}>No links yet.</p>
      ) : (
        <ul className={styles.people}>
          {items.map((p) => (
            <PersonRow
              key={p.id}
              id={p.id}
              name={p.is_me ? "You" : p.name}
              photoUrl={p.photo_path ? (urls.get(p.photo_path) ?? null) : null}
              meta={p.mutual ? "Linked with you too" : null}
            />
          ))}
        </ul>
      )}
      {(page > 0 || hasMore) && (
        <div className={styles.row} style={{ marginTop: "var(--space-4)" }}>
          {page > 0 && (
            <Link
              className="btn btn-quiet btn-small"
              href={`/u/${userId}?lp=${page - 1}#links`}
            >
              Previous
            </Link>
          )}
          {hasMore && (
            <Link
              className="btn btn-quiet btn-small"
              href={`/u/${userId}?lp=${page + 1}#links`}
            >
              More links
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
