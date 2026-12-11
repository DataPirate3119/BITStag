import Link from "next/link";
import { displayName, sharedLabel, type Suggestion } from "@/lib/graph";
import { Avatar } from "./Avatar";
import styles from "./graph.module.css";

function reason(s: Suggestion) {
  const parts: string[] = [];
  if (s.wingies) parts.push("Wingies");
  if (s.mutuals > 0) parts.push(s.mutuals === 1 ? "1 mutual link" : `${s.mutuals} mutual links`);
  parts.push(...s.shared.slice(0, 3).map(sharedLabel));
  return parts.join(", ");
}

/** "People you may want to link with" on Home. Only leads to profiles. */
export function Suggestions({ people, urls }: { people: Suggestion[]; urls: Map<string, string> }) {
  if (people.length === 0) return null;
  return (
    <section style={{ marginTop: "var(--space-8)" }}>
      <h2>People you may want to link with</h2>
      <ul className={styles.suggestions}>
        {people.map((p) => (
          <li key={p.id} className={styles.suggestion}>
            <Avatar name={displayName(p)} url={p.photo_path ? (urls.get(p.photo_path) ?? null) : null} />
            <div>
              <Link href={`/u/${p.id}`}>{displayName(p)}</Link>
              <span className={styles.why}>{reason(p)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
