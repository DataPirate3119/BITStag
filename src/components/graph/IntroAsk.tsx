"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { requestIntro } from "@/app/(main)/intro-actions";

/** Ask the first person in the chain to pass an introduction along. */
export function IntroAsk({ target, chain, firstName, targetName }: { target: string; chain: string[]; firstName: string; targetName: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  if (sent) {
    return (
      <p role="status">
        Sent to {firstName}. You&apos;ll hear if {targetName} accepts. <Link href="/intros">See your requests</Link>
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" className="btn btn-quiet" onClick={() => setOpen(true)}>
        Ask {firstName} for an introduction
      </button>
    );
  }
  return (
    <form
      style={{ display: "grid", gap: "var(--space-2)", maxWidth: 520 }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await requestIntro(target, chain, message);
          if (r.ok) setSent(true);
          else setError(r.error);
        });
      }}
    >
      <label htmlFor="intro-msg" style={{ fontWeight: 600 }}>
        Why would you like to meet {targetName}?
      </label>
      <textarea
        id="intro-msg"
        className="textarea"
        rows={3}
        maxLength={280}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="We're both in the robotics club and I'd love to hear about their project."
      />
      <span className="field-hint">
        {message.length}/280. Each person along the chain sees this and chooses whether to pass it on. If {targetName} accepts, you&apos;re linked
        and can chat.
      </span>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !message.trim()}>
          {pending ? "Sending…" : "Send request"}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
