"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { branchCodesFromStudentId, isValidStudentId } from "@/lib/identity";
import { completeOnboarding, type OnboardingState } from "./actions";
import styles from "./onboarding.module.css";

type Branch = { code: string; name: string };

export function OnboardingForm({ defaultName, branches }: { defaultName: string; branches: Branch[] }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(completeOnboarding, {});
  const [studentId, setStudentId] = useState(state.values?.studentId ?? "");
  const [branch, setBranch] = useState(state.values?.branch ?? "");
  const fe = state.fieldErrors ?? {};

  function onIdChange(value: string) {
    setStudentId(value);
    // Pre-fill the branch from the ID once it is complete; the student can change it.
    if (!branch && isValidStudentId(value)) {
      const [first] = branchCodesFromStudentId(value);
      if (first && branches.some((b) => b.code === first)) setBranch(first);
    }
  }

  return (
    <form action={action} className={styles.form} noValidate>
      <div className="field">
        <label htmlFor="name">Your name</label>
        <input
          id="name"
          name="name"
          className="input"
          defaultValue={state.values?.name ?? defaultName}
          autoComplete="name"
          maxLength={80}
          required
          aria-invalid={Boolean(fe.name)}
          aria-describedby={fe.name ? "name-error" : undefined}
        />
        {fe.name && <p id="name-error" className="error-text">{fe.name}</p>}
      </div>

      <div className="field">
        <label htmlFor="studentId">Student ID</label>
        <input
          id="studentId"
          name="studentId"
          className="input"
          value={studentId}
          onChange={(e) => onIdChange(e.target.value)}
          placeholder="2026A7PS0123P"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={13}
          required
          aria-invalid={Boolean(fe.studentId)}
          aria-describedby={fe.studentId ? "sid-error sid-hint" : "sid-hint"}
        />
        <p id="sid-hint" className="field-hint">
          As printed on your ID card. You can set it only once, so double-check it.
        </p>
        {fe.studentId && <p id="sid-error" className="error-text">{fe.studentId}</p>}
      </div>

      <div className="field">
        <label htmlFor="branch">Branch</label>
        <select
          id="branch"
          name="branch"
          className="select"
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          required
          aria-invalid={Boolean(fe.branch)}
        >
          <option value="" disabled>
            Pick your branch
          </option>
          {branches.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name} ({b.code})
            </option>
          ))}
        </select>
        {fe.branch && <p className="error-text">{fe.branch}</p>}
      </div>

      <label className={styles.consent}>
        <input type="checkbox" name="consent" required aria-invalid={Boolean(fe.consent)} />
        <span>
          I&apos;ve read the <Link href="/privacy" target="_blank">privacy notice</Link>. My name, photo and the fields
          I mark &ldquo;Everyone&rdquo; are visible to BITS Pilani students on BITStag.
        </span>
      </label>
      {fe.consent && <p className="error-text">{fe.consent}</p>}

      {state.error && (
        <p className="error-text" role="alert">
          {state.error}
        </p>
      )}

      <button className="btn btn-primary" type="submit" disabled={pending}>
        {pending ? "Saving…" : "Join BITStag"}
      </button>
    </form>
  );
}
