"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { findConnection } from "@/app/(main)/graph-actions";
import { displayName, FINDER_MESSAGES, type FinderResult, introChain } from "@/lib/graph";
import { IntroAsk } from "./IntroAsk";
import { Avatar } from "./Avatar";
import { SharedChips } from "./SharedChips";
import styles from "./graph.module.css";

/**
 * The "Find connection" button and its result. Runs only on tap, because
 * every search counts towards the hourly limit.
 */
export function FinderRun({ to, from, introsOn = false }: { to: string; from: string | null; introsOn?: boolean }) {
  const [result, setResult] = useState<FinderResult | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      try {
        const r = await findConnection(to, from);
        setResult(r.result);
        setUrls(r.photos);
      } catch {
        setResult({ status: "timeout" });
      }
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-primary"
        onClick={run}
        disabled={pending}
      >
        {pending ? "Searching…" : result ? "Search again" : "Find connection"}
      </button>
      <div aria-live="polite">
        {result && result.status !== "found" && (
          <p className={styles.message}>{FINDER_MESSAGES[result.status]}</p>
        )}
        {result?.status === "found" && (
          <>
            <p style={{ marginTop: "var(--space-6)" }}>
              {result.hops.length === 1
                ? "They're directly connected."
                : `${result.hops.length} steps apart.`}
            </p>
            <ol className={styles.chain}>
              {result.steps.map((s, i) => (
                <li key={s.id} style={{ listStyle: "none" }}>
                  {i > 0 && (
                    <div
                      className={`${styles.hop} ${result.hops[i - 1].kind === "wingies" ? styles.hopWingies : ""}`}
                      style={{ animationDelay: `${i * 90}ms` }}
                    >
                      <span className={styles.hopKind}>
                        {result.hops[i - 1].kind === "wingies"
                          ? "wingies"
                          : "linked"}
                      </span>
                      <SharedChips
                        shared={result.hops[i - 1].shared}
                        label="What they have in common"
                      />
                    </div>
                  )}
                  <div
                    className={styles.step}
                    style={{ animationDelay: `${i * 90 + 45}ms` }}
                  >
                    <Avatar
                      name={displayName(s)}
                      url={s.photo_path ? (urls[s.photo_path] ?? null) : null}
                    />
                    {s.is_me ? (
                      <span>You</span>
                    ) : (
                      <Link href={`/u/${s.id}`}>{displayName(s)}</Link>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {introsOn && (() => {
              const ids = introChain(result);
              const last = result.steps[result.steps.length - 1];
              if (!ids || last.linked) return null;
              return (
                <IntroAsk
                  target={last.id}
                  chain={ids}
                  firstName={displayName(result.steps[1])}
                  targetName={displayName(last)}
                />
              );
            })()}
          </>
        )}
      </div>
    </>
  );
}
