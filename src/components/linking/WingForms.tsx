"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createWing, joinWing, leaveWing } from "@/app/(main)/link-actions";
import { cleanCode, codeFromHash } from "@/lib/linking";
import styles from "./linking.module.css";

/** Pick a wing in your bhawan and enter its current Wingtag. */
export function JoinWingForm({ wings }: { wings: { id: string; name: string }[] }) {
  const router = useRouter();
  const [wingId, setWingId] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await joinWing(wingId, code);
          if (r.ok) router.refresh();
          else setError(r.error);
        });
      }}
    >
      <div className="field">
        <label htmlFor="wing">Wing</label>
        <select id="wing" className="select" value={wingId} onChange={(e) => setWingId(e.target.value)} required>
          <option value="">Pick your wing</option>
          {wings.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="wingtag">Wingtag</label>
        <input
          id="wingtag"
          className={`input ${styles.codeInput}`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(cleanCode(e.target.value))}
          aria-describedby="wingtag-hint"
          required
        />
        <span id="wingtag-hint" className="field-hint">
          Any wingie can show you the 6-digit Wingtag on their Wing page.
        </span>
      </div>
      <p className={styles.status} role="status">
        {error && <span className="error-text">{error}</span>}
      </p>
      <button type="submit" className="btn btn-primary" disabled={pending || !wingId || code.length !== 6}>
        {pending ? "Joining…" : "Join wing"}
      </button>
    </form>
  );
}

/** Join from a scanned QR: the Wingtag arrives in the fragment, Join still needs a tap. */
export function JoinWingFromQr({
  wingId,
  wingName,
  currentWing,
}: {
  wingId: string;
  wingName: string;
  currentWing: string | null;
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [fromQr, setFromQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    const c = codeFromHash(window.location.hash);
    // The URL fragment is outside React; read it once after hydration.
    if (c) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCode(c);
      setFromQr(true);
      history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await joinWing(wingId, code);
          if (r.ok) router.push("/wing");
          else {
            setError(r.error);
            setFromQr(false);
            setCode("");
          }
        });
      }}
    >
      {currentWing && (
        <p className={styles.confirm}>
          You&apos;re in {currentWing} now. Joining {wingName} takes you out of it.
        </p>
      )}
      {fromQr ? (
        <p>The Wingtag came from the QR. Tap Join to become a wingie.</p>
      ) : (
        <div className="field">
          <label htmlFor="wingtag">Wingtag</label>
          <input
            id="wingtag"
            className={`input ${styles.codeInput}`}
            inputMode="numeric"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            required
          />
        </div>
      )}
      <p className={styles.status} role="status">
        {error && <span className="error-text">{error}</span>}
      </p>
      <button type="submit" className="btn btn-primary" disabled={pending || code.length !== 6}>
        {pending ? "Joining…" : currentWing ? `Leave ${currentWing} and join` : `Join ${wingName}`}
      </button>
    </form>
  );
}

export function CreateWingForm({ hostelName }: { hostelName: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await createWing(name);
          if (r.ok) router.refresh();
          else setError(r.error);
        });
      }}
    >
      <div className="field">
        <label htmlFor="wing-name">Wing name</label>
        <input
          id="wing-name"
          className="input"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-describedby="wing-name-hint"
          required
        />
        <span id="wing-name-hint" className="field-hint">
          The name your wing goes by in {hostelName}. You&apos;ll be its first member.
        </span>
      </div>
      <p className={styles.status} role="status">
        {error && <span className="error-text">{error}</span>}
      </p>
      <button type="submit" className="btn btn-quiet" disabled={pending || name.trim() === ""}>
        {pending ? "Creating…" : "Create wing"}
      </button>
    </form>
  );
}

export function LeaveWingButton({ wingName }: { wingName: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!asking) {
    return (
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setAsking(true)}>
        Leave wing
      </button>
    );
  }
  return (
    <div className={styles.confirm} role="group" aria-label="Confirm leaving the wing">
      <p>Leave {wingName}? You&apos;ll need the current Wingtag to join again.</p>
      {error && <p className="error-text">{error}</p>}
      <div className={styles.row}>
        <button
          type="button"
          className="btn btn-primary btn-small"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await leaveWing();
              if (r.ok) router.refresh();
              else setError(r.error);
            })
          }
        >
          {pending ? "Leaving…" : "Leave"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setAsking(false)}>
          Stay
        </button>
      </div>
    </div>
  );
}
