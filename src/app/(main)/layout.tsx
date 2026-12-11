import { Suspense } from "react";
import Link from "next/link";
import { FestBanner } from "@/components/fest/FestBanner";
import { HeaderBadges, HeaderBadgesFallback } from "./HeaderBadges";
import { NavLinks } from "./NavLinks";
import styles from "./main.module.css";

export default function MainLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          BITS<span>tag</span>
        </Link>
        <div className={styles.topActions}>
          <Suspense fallback={<HeaderBadgesFallback />}>
            <HeaderBadges />
          </Suspense>
          <Link href="/settings" className="btn btn-quiet btn-small">
            Settings
          </Link>
        </div>
      </header>
      <Suspense fallback={null}>
        <FestBanner />
      </Suspense>
      <main className={styles.main}>{children}</main>
      <Suspense fallback={<nav className={styles.nav} aria-label="Main" />}>
        <NavLinks />
      </Suspense>
    </div>
  );
}
