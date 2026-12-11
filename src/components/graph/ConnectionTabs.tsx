import Link from "next/link";
import styles from "./graph.module.css";

const TABS = [
  { href: "/links", label: "My links" },
  { href: "/links/finder", label: "Find a connection" },
  { href: "/links/map", label: "Constellation" },
  { href: "/intros", label: "Introductions" },
] as const;

/** Sub-navigation for the Links tab. `current` is the page being shown. */
export function ConnectionTabs({
  current,
}: {
  current: (typeof TABS)[number]["href"];
}) {
  return (
    <nav className={styles.tabs} aria-label="Connections">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
