import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DuneScene } from "@/components/scene/DuneScene";
import { safeNextPath } from "@/lib/safe-redirect";
import { GoogleButton } from "./GoogleButton";
import styles from "./login.module.css";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  domain: "That Google account is not a BITS Pilani one. Sign in with your @pilani.bits-pilani.ac.in account.",
  account:
    "We couldn't set up your BITStag account. Sign in again with your @pilani.bits-pilani.ac.in account, or contact support if this keeps happening.",
  signin: "Sign-in did not finish. Try again, and pick your BITS account when Google asks.",
};

async function SignInPanel({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const errorKey = typeof params.error === "string" ? params.error : null;
  const error = errorKey ? (ERRORS[errorKey] ?? ERRORS.signin) : null;
  return (
    <>
      {params.deleted === "1" && (
        <p className={styles.note} role="status">
          Your account and everything in it has been deleted. Thanks for being part of BITStag.
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <GoogleButton next={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className={styles.page}>
      <div className={styles.hero}>
        <DuneScene animated />
      </div>
      <section className={styles.panel}>
        <h1 className={styles.wordmark}>
          BITS<span>tag</span>
        </h1>
        <p className={styles.lede}>Everyone on campus is a few links away. Find them, link up, say hi.</p>
        <Suspense fallback={<GoogleButton next="/" />}>
          <SignInPanel searchParams={searchParams} />
        </Suspense>
        <p className={styles.note}>
          Only @pilani.bits-pilani.ac.in accounts can sign in. See how we handle your data in the{" "}
          <Link href="/privacy">privacy notice</Link>.
        </p>
      </section>
    </main>
  );
}
