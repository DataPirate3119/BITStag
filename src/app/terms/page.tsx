import type { Metadata } from "next";
import Link from "next/link";
import styles from "@/components/legal/legal.module.css";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <main className={styles.page}>
      <h1>Terms of use</h1>
      <p className={styles.updated}>Last updated 11 December 2026</p>

      <p>
        BITStag is a free, student-run app for BITS Pilani students. It is not an official BITS Pilani service. By
        using it you agree to these terms.
      </p>

      <h2>Who can use it</h2>
      <p>Current BITS Pilani, Pilani campus students with an @pilani.bits-pilani.ac.in Google account.</p>

      <h2>Be yourself, and be decent</h2>
      <ul>
        <li>Use your real name and your own Student ID. Pretending to be someone else gets the account suspended.</li>
        <li>No harassment, hate, threats, sexual content, spam or sharing other people&apos;s private information.</li>
        <li>Only share your BITStag code with people you actually want to link with.</li>
        <li>Report anything that breaks these rules. Reports go to the app admin.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        You own what you post. You let BITStag show it to the people your visibility settings allow. Remove it any
        time.
      </p>

      <h2>Moderation</h2>
      <p>
        The admin can remove content and suspend accounts that break these terms. Board coordinators can moderate
        their own boards.
      </p>

      <h2>No guarantees</h2>
      <p>
        BITStag is provided as it is, by students, for free. It may change, go down or lose features. We are not
        responsible for what other users say or do.
      </p>

      <h2>Contact</h2>
      <p>
        {SUPPORT_EMAIL ? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> : "Use the support address in the app"}.
      </p>

      <p className={styles.back}>
        <Link href="/">Back to BITStag</Link>
      </p>
    </main>
  );
}
