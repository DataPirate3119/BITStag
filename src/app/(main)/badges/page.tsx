import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BadgeSwitch } from "@/components/badges/BadgeSwitch";
import styles from "@/components/linking/linking.module.css";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Badges" };

type Badge = { id: string; name: string; description: string; earned_at: string | null; shown: boolean };
type Stats = { links: number; branches: number; hostels: number; hostels_total: number; clubs: number };

/** How far along an unearned badge is, from my own counts. */
function progress(id: string, s: Stats): string | null {
  switch (id) {
    case "first_link":
      return `${Math.min(s.links, 1)} of 1 link`;
    case "ten_links":
      return `${Math.min(s.links, 10)} of 10 links`;
    case "fifty_links":
      return `${Math.min(s.links, 50)} of 50 links`;
    case "hundred_links":
      return `${Math.min(s.links, 100)} of 100 links`;
    case "cross_branch_connector":
      return `${Math.min(s.branches, 5)} of 5 branches`;
    case "hostel_hopper":
      return `${s.hostels} of ${s.hostels_total} bhawans`;
    case "club_crossover":
      return `${Math.min(s.clubs, 5)} of 5 clubs`;
    default:
      return null;
  }
}

function when(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

async function Badges() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_badges");
  if (error) console.error("[badges] my_badges failed", error);
  const d = data as { stats: Stats; badges: Badge[] } | null;
  if (!d) return <p className="field-hint">Badges aren&apos;t switched on right now.</p>;
  const earned = d.badges.filter((b) => b.earned_at);
  const next = d.badges.filter((b) => !b.earned_at);
  return (
    <>
      <section className={styles.section} aria-labelledby="earned">
        <h2 id="earned">Earned</h2>
        {earned.length === 0 ? (
          <p className="field-hint">
            None yet. Your first one comes with your first link: <Link href="/tag">open My BITStag</Link>.
          </p>
        ) : (
          <ul className={styles.people}>
            {earned.map((b) => (
              <li key={b.id} className={styles.person} style={{ gridTemplateColumns: "1fr auto" }}>
                <div>
                  <div className={styles.personName}>{b.name}</div>
                  <div className={styles.personMeta}>
                    {b.description}. Earned {when(b.earned_at as string)}.
                  </div>
                </div>
                <BadgeSwitch id={b.id} name={b.name} shown={b.shown} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {next.length > 0 && (
        <section className={styles.section} aria-labelledby="next">
          <h2 id="next">Still to earn</h2>
          <ul className={styles.people}>
            {next.map((b) => (
              <li key={b.id} className={styles.person} style={{ gridTemplateColumns: "1fr" }}>
                <div>
                  <div className={styles.personName}>{b.name}</div>
                  <div className={styles.personMeta}>
                    {b.description}. {progress(b.id, d.stats)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function BadgesPage() {
  return (
    <>
      <h1>Badges</h1>
      <p className={styles.lead}>
        Milestones from your links. They&apos;re private: nobody sees one unless you switch it on, and there&apos;s no leaderboard.{" "}
        <Link href="/recap">See your year in links</Link>
      </p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Badges />
      </Suspense>
    </>
  );
}
