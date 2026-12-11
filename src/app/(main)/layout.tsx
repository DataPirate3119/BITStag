import { Suspense } from "react";
import Link from "next/link";
import { NavLinks } from "./NavLinks";
import styles from "./main.module.css";

export default function MainLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          BITS<span>tag</span>
        </Link>
        <Link href="/settings" className="btn btn-quiet btn-small">
          Settings
        </Link>
      </header>
      <main className={styles.main}>{children}</main>
      <Suspense fallback={<nav className={styles.nav} aria-label="Main" />}>
        <NavLinks />
      </Suspense>
    </div>
  );
}
