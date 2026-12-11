"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { redeemCode } from "@/app/(main)/link-actions";
import { cleanCode, codeFromHash } from "@/lib/linking";
import styles from "./linking.module.css";

type Person = { name: string; photoUrl: string | null };

function Initials({ p }: { p: Person }) {
  const i = p.name
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span className={styles.momentTag}>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
      {p.photoUrl ? <img src={p.photoUrl} alt="" /> : <span aria-hidden="true">{i || "?"}</span>}
    </span>
  );
}

export function LinkedMoment({ me, them, targetId }: { me: Person; them: Person; targetId: string }) {
  return (
    <section aria-live="polite">
      <div className={styles.moment} aria-hidden="true">
        <Initials p={me} />
        <svg className={styles.thread} viewBox="0 0 96 40">
          <path d="M2 20 C 26 2, 70 38, 94 20" />
        </svg>
        <Initials p={them} />
      </div>
      <h1 className={styles.momentTitle}>Linked!</h1>
      <p className={styles.momentText}>
        You and {them.name} can now see each other&apos;s Linked only details.
      </p>
      <div className={styles.centerActions}>
        <Link href={`/u/${targetId}`} className="btn btn-primary">
          Add how you met
        </Link>
        <Link href="/tag" className="btn btn-quiet">
          Back to my tag
        </Link>
      </div>
    </section>
  );
}

/**
 * Link with one person. Both the person (from the URL) and their code are
 * needed. From a QR the code arrives in the fragment and is filled in, but
 * nothing happens until Link is tapped.
 */
export function LinkForm({ targetId, me, them }: { targetId: string; me: Person; them: Person }) {
  const [code, setCode] = useState("");
  const [fromQr, setFromQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const c = codeFromHash(window.location.hash);
    if (c) {
      // The URL fragment is outside React; read it once after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCode(c);
      setFromQr(true);
      // Drop the code from the address bar and history.
      history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  if (linked) return <LinkedMoment me={me} them={them} targetId={targetId} />;

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await redeemCode(targetId, code, fromQr ? "qr" : "code");
          if (r.ok) setLinked(true);
          else {
            setError(r.error);
            // A stale QR code: let them type the one on the other screen.
            setFromQr(false);
            setCode("");
          }
        });
      }}
    >
      {fromQr ? (
        <p>Their code came from the QR. Tap Link to connect.</p>
      ) : (
        <div className="field">
          <label htmlFor="code">Their 6-digit BITStag code</label>
          <input
            id="code"
            className={`input ${styles.codeInput}`}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            aria-invalid={error ? true : undefined}
            aria-describedby="code-hint"
            required
          />
          <span id="code-hint" className="field-hint">
            Ask them to open My BITStag. Codes change, so use the one on their screen now.
          </span>
        </div>
      )}
      <p className={styles.status} role="status">
        {error && <span className="error-text">{error}</span>}
      </p>
      <button type="submit" className="btn btn-primary" disabled={pending || code.length !== 6}>
        {pending ? "Linking…" : `Link with ${them.name}`}
      </button>
    </form>
  );
}
