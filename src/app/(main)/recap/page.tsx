import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RecapShare } from "@/components/badges/RecapShare";
import styles from "@/components/linking/linking.module.css";
import { tagLabel } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your year in links" };

type Recap = {
  year: number;
  summary: { from: string; to: string; partial?: boolean; links: number; branches: number; hostels: number; top_tag: string | null; intros: number };
};

function day(d: string) {
  return new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

async function YearInLinks() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_recap");
  if (error) console.error("[recap] my_recap failed", error);
  const r = data as Recap | null;
  if (!r) {
    return (
      <p className="field-hint">
        Your recap arrives at the end of the academic year (31 May). Until then, keep linking: <Link href="/badges">see your badges</Link>.
      </p>
    );
  }
  const s = r.summary;
  const top = tagLabel(s.top_tag);
  return (
    <>
      <p>
        From {day(s.from)} to {day(s.to)}
        {s.partial ? " (so far)" : ""}: you made <strong>{s.links}</strong> {s.links === 1 ? "link" : "links"} across{" "}
        <strong>{s.branches}</strong> {s.branches === 1 ? "branch" : "branches"} and <strong>{s.hostels}</strong>{" "}
        {s.hostels === 1 ? "bhawan" : "bhawans"}
        {s.intros > 0 ? (
          <>
            , and were part of <strong>{s.intros}</strong> {s.intros === 1 ? "introduction" : "introductions"}
          </>
        ) : null}
        .{top ? ` You met the most people at ${top}.` : ""}
      </p>
      <RecapShare
        data={{ year: r.year, links: s.links, branches: s.branches, hostels: s.hostels, intros: s.intros, topTag: top }}
      />
    </>
  );
}

export default function RecapPage() {
  return (
    <>
      <h1>Your year in links</h1>
      <p className={styles.lead}>Only you can see this. Share the image if you like: it shows counts, never names.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <YearInLinks />
      </Suspense>
    </>
  );
}
