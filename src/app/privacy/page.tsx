import type { Metadata } from "next";
import Link from "next/link";
import styles from "@/components/legal/legal.module.css";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Privacy notice" };

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <h1>Privacy notice</h1>
      <p className={styles.updated}>Last updated 11 December 2026</p>

      <p>
        BITStag is a student-run app that helps BITS Pilani students find and connect with each other. It is not an
        official service of BITS Pilani. This notice explains what we collect, who can see it and what you can do
        about it.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>From your Google account: your name and your @pilani.bits-pilani.ac.in email address.</li>
        <li>What you enter at sign-up: your Student ID and branch.</li>
        <li>
          What you choose to add later, all optional: photo, departments, clubs, sports teams, bhawan, room number,
          CGPA, hometown, birthday, hobbies, open-to choices, ask-me-about lines and posts.
        </li>
        <li>What you do in the app: who you link with, messages you send and reports you file.</li>
      </ul>
      <p>We do not use advertising, we do not sell data, and we never ask for your ERP or institute passwords.</p>

      <h2>Who can see it</h2>
      <ul>
        <li>
          Fields you mark <strong>Everyone</strong> are visible to BITS Pilani students signed in to BITStag.
        </li>
        <li>
          Fields you mark <strong>Linked only</strong> are visible only to people who linked with you using your
          BITStag code. Room number, CGPA, birthday and wing start as linked only.
        </li>
        <li>Your email address and Student ID check result are never shown to other students.</li>
        <li>The app admin can see account details when handling reports or abuse.</li>
      </ul>

      <h2>Student ID check</h2>
      <p>
        To show a &ldquo;Verified student&rdquo; badge, we compare your email, the Student ID you enter and your
        name with the institute&apos;s list of students (email, Student ID and name), kept on our server where other
        students cannot read it. If they match, you are verified straight away. If they do not, the admin reviews it
        instead of blocking you.
      </p>

      <h2>Where it is stored</h2>
      <p>
        Data is stored with Supabase in their Mumbai (India) region. Photos are stored privately and shown through
        short-lived links. Location data inside photos is removed before upload.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your profile while your account exists. Short-lived features delete their data on their own, for
        example check-ins after 2 hours. When you delete your account, your profile, photos, links, messages and
        notes are deleted.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Change what&apos;s on your profile and who sees each field at any time.</li>
        <li>Ask for a copy of your data, a correction or deletion by emailing support.</li>
        <li>An in-app &ldquo;Delete my account&rdquo; option is coming in an upcoming update.</li>
      </ul>

      <h2>Contact</h2>
      <p>
        Questions or requests:{" "}
        {SUPPORT_EMAIL ? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> : "the support address in the app"}.
      </p>

      <p className={styles.back}>
        <Link href="/">Back to BITStag</Link>
      </p>
    </main>
  );
}
