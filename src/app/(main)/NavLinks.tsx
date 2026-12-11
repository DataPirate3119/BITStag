"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./main.module.css";

const TABS = [
  { href: "/", label: "Home", icon: "M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" },
  { href: "/search", label: "Search", icon: "M10.5 4a6.5 6.5 0 0 1 5.2 10.4l4.4 4.4-1.4 1.4-4.4-4.4A6.5 6.5 0 1 1 10.5 4zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z" },
  { href: "/tag", label: "My tag", icon: "M3 7.5 7.5 3H20a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7.5L3 16.5zM7 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11 9v2h7V9zm0 4v2h5v-2z" },
  { href: "/boards", label: "Boards", icon: "M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-5.6l1.5 3.5-1.8.8L12.3 17h-.6l-1.8 4.3-1.8-.8L9.6 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm2 3v2h8V7zm0 4v2h12v-2z" },
  { href: "/links", label: "Links", icon: "M10.6 13.4a1 1 0 0 1 0-1.4l3-3a1 1 0 1 1 1.4 1.4l-3 3a1 1 0 0 1-1.4 0zM8.2 18.8a3.6 3.6 0 0 1-5-5l3-3 1.4 1.4-3 3a1.6 1.6 0 0 0 2.2 2.2l3-3 1.4 1.4zm7.6-6.6-1.4-1.4 3-3a1.6 1.6 0 0 0-2.2-2.2l-3 3-1.4-1.4 3-3a3.6 3.6 0 0 1 5 5z" },
  { href: "/profile", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0z" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className={styles.nav} aria-label="Main">
      {TABS.map((t) => {
        const active = t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={styles.tab} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d={t.icon} fill="currentColor" />
            </svg>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
