import { boardMonogram, type BoardType } from "@/lib/boards";
import styles from "./boards.module.css";

/** A board's stamped crest: round for clubs, square-cornered for departments. */
export function Crest({ name, shortName, type, large }: { name: string; shortName?: string | null; type: BoardType; large?: boolean }) {
  const cls = [styles.crest, type === "department" ? styles.crestDept : "", large ? styles.crestLarge : ""].join(" ");
  return (
    <span className={cls} aria-hidden="true">
      {boardMonogram(name, shortName)}
    </span>
  );
}
