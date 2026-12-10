import styles from "./page.module.css";

// Phase 0 placeholder. Screens arrive from Phase 1 onwards.
export default function Home() {
  return (
    <main className={styles.main}>
      <section className={styles.card}>
        <h1 className={styles.title}>BITStag</h1>
        <p className={styles.lede}>
          Everyone on campus, a few links away. Still setting up the bhawan; check back after midsems.
        </p>
        <span className={styles.chip}>Pilani pilot · coming soon</span>
      </section>
    </main>
  );
}
