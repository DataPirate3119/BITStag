import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConnectionTabs } from "@/components/graph/ConnectionTabs";
import { IntroActions } from "@/components/graph/IntroActions";
import styles from "@/components/linking/linking.module.css";
import { displayName, INTRO_STATUS, type IntroCard, type MyIntros } from "@/lib/graph";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Introductions" };

const who = (p: IntroCard) => (p.name ? <Link href={`/u/${p.id}`}>{p.name}</Link> : <span>{displayName(p)}</span>);

async function Intros() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_intros");
  if (error) console.error("[intros] my_intros failed", error);
  const d = data as MyIntros | null;
  if (!d) return <p className="error-text">Couldn&apos;t load introductions. Refresh to try again.</p>;
  const nothing = d.incoming.length + d.to_pass.length + d.sent.length === 0;
  return (
    <>
      {nothing && (
        <p className="field-hint">
          No introductions yet. To ask for one, <Link href="/links/finder">find a connection</Link> to someone you&apos;re not linked
          with and ask the first person in the chain.
        </p>
      )}

      {d.incoming.length > 0 && (
        <section className={styles.section} aria-labelledby="in">
          <h2 id="in">Someone wants to meet you</h2>
          <ul className={styles.people}>
            {d.incoming.map((r) => (
              <li key={r.id} className={styles.confirm}>
                <p style={{ margin: 0 }}>
                  {who(r.requester)} asked to be introduced to you, through{" "}
                  {r.chain.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && (i === r.chain.length - 1 ? " and " : ", ")}
                      {who(c)}
                    </span>
                  ))}
                  .
                </p>
                <blockquote style={{ margin: 0, fontStyle: "italic" }}>&ldquo;{r.message}&rdquo;</blockquote>
                <p className="field-hint" style={{ margin: 0 }}>
                  Accepting links you, so you can see each other&apos;s linked-only details and chat. Declining just shows them &ldquo;not
                  accepted&rdquo;.
                </p>
                <IntroActions id={r.id} mode="answer" requesterName={displayName(r.requester)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.to_pass.length > 0 && (
        <section className={styles.section} aria-labelledby="pass">
          <h2 id="pass">Asked to introduce</h2>
          <ul className={styles.people}>
            {d.to_pass.map((r) => (
              <li key={r.id} className={styles.confirm}>
                <p style={{ margin: 0 }}>
                  {who(r.requester)} would like to meet {who(r.target)}
                  {r.next.id !== r.target.id && <> and asks you to pass this on to {who(r.next)}</>}.
                </p>
                <blockquote style={{ margin: 0, fontStyle: "italic" }}>&ldquo;{r.message}&rdquo;</blockquote>
                <p className="field-hint" style={{ margin: 0 }}>
                  If you decline, {displayName(r.requester)} only sees &ldquo;not accepted&rdquo;, never who said no.
                </p>
                <IntroActions id={r.id} mode="pass" requesterName={displayName(r.requester)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.sent.length > 0 && (
        <section className={styles.section} aria-labelledby="sent">
          <h2 id="sent">Your requests</h2>
          <ul className={styles.people}>
            {d.sent.map((r) => (
              <li key={r.id} className={styles.person} style={{ gridTemplateColumns: "1fr auto" }}>
                <div>
                  <div className={styles.personName}>To meet {who(r.target)}</div>
                  <div className={styles.personMeta}>{INTRO_STATUS[r.status] ?? r.status}</div>
                </div>
                {r.status === "pending" ? <IntroActions id={r.id} mode="sent" requesterName="" /> : <span />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function IntrosPage() {
  return (
    <>
      <h1>Introductions</h1>
      <ConnectionTabs current="/intros" />
      <p className={styles.lead}>Get introduced to someone through the people you&apos;re linked with. Each person along the way agrees first.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Intros />
      </Suspense>
    </>
  );
}
