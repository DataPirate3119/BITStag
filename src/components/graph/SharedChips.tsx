import { sharedLabel, type Shared } from "@/lib/graph";
import styles from "./graph.module.css";

export function SharedChips({
  shared,
  label,
}: {
  shared: Shared[];
  label: string;
}) {
  if (shared.length === 0) return null;
  return (
    <ul className={styles.chips} aria-label={label}>
      {shared.map((s) => (
        <li key={`${s.kind}:${s.label}`}>{sharedLabel(s)}</li>
      ))}
    </ul>
  );
}
