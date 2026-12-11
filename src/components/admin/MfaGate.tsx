"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { cleanCode } from "@/lib/linking";
import styles from "@/components/linking/linking.module.css";

type Setup = { factorId: string; qr: string | null; secret: string | null };

/**
 * Second step for staff: an authenticator app code (TOTP). The first time,
 * it shows a QR to add BITStag to the app; after that it only asks for the
 * 6-digit code. Admin data stays locked until this session has passed it.
 */
export function MfaGate() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) {
        setError("Could not check your sign-in factors. Reload to try again.");
        return;
      }
      const verified = data.totp[0];
      if (verified) {
        setSetup({ factorId: verified.id, qr: null, secret: null });
        return;
      }
      // Clear half-finished setups from earlier visits before starting again.
      for (const f of data.all.filter((x) => x.factor_type === "totp" && x.status !== "verified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: "totp" });
      if (enrollError || !enrolled) {
        setError("Could not start authenticator setup. Reload to try again.");
        return;
      }
      setSetup({ factorId: enrolled.id, qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
    })();
  }, []);

  return (
    <section>
      <h1>Confirm it&apos;s you</h1>
      <p className={styles.lead}>
        The admin area needs a second step: a 6-digit code from an authenticator app (Google Authenticator, Microsoft
        Authenticator, 1Password and others work).
      </p>
      {setup?.qr && (
        <div className={styles.confirm} style={{ marginTop: "var(--space-4)" }}>
          <p>First time here: scan this with your authenticator app, then enter the code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL from Supabase */}
          <img src={setup.qr} alt="QR code to add BITStag to your authenticator app" width={200} height={200} />
          {setup.secret && (
            <p className="field-hint">
              Can&apos;t scan? Enter this key instead: <code style={{ wordBreak: "break-all" }}>{setup.secret}</code>
            </p>
          )}
        </div>
      )}
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (!setup) return;
          setError(null);
          start(async () => {
            const supabase = createClient();
            const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
              factorId: setup.factorId,
              code,
            });
            if (verifyError) {
              setError("That code didn't work. Codes change every 30 seconds: use the current one.");
              setCode("");
            } else {
              router.refresh();
            }
          });
        }}
      >
        <div className="field">
          <label htmlFor="mfa-code">Authenticator code</label>
          <input
            id="mfa-code"
            className={`input ${styles.codeInput}`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            required
          />
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={!setup || pending || code.length !== 6}>
          {pending ? "Checking…" : "Continue"}
        </button>
      </form>
    </section>
  );
}
