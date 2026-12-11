import type { Metadata } from "next";
import styles from "./offline.module.css";

export const metadata: Metadata = { title: "Offline" };

// Served by the service worker when a page cannot load without a connection.
export default function Offline() {
  return (
    <main className={styles.main}>
      <section className={styles.card}>
        <h1 className={styles.title}>No network</h1>
        <p className={styles.lede}>
          Looks like the campus Wi-Fi wandered off to CP. BITStag will pick up where you left off once you are back
          online.
        </p>
      </section>
    </main>
  );
}
