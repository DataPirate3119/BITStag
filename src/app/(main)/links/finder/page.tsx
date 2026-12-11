import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConnectionTabs } from "@/components/graph/ConnectionTabs";
import { FinderRun } from "@/components/graph/FinderRun";
import styles from "@/components/graph/graph.module.css";
import linking from "@/components/linking/linking.module.css";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Find a connection" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function param(v: string | string[] | undefined) {
  return typeof v === "string" ? v.trim() : undefined;
}
function uuidParam(v: string | string[] | undefined) {
  const s = param(v);
  return s && UUID.test(s) ? s.toLowerCase() : undefined;
}

type Hit = {
  id: string;
  name: string | null;
  branch_code: string | null;
  hostel_name: string | null;
};

function href(next: {
  from?: string;
  to?: string;
  pick?: "from" | "to";
  q?: string;
}) {
  const sp = new URLSearchParams();
  if (next.from) sp.set("from", next.from);
  if (next.to) sp.set("to", next.to);
  if (next.pick) sp.set("pick", next.pick);
  if (next.q) sp.set("q", next.q);
  const s = sp.toString();
  return `/links/finder${s ? `?${s}` : ""}`;
}

async function Finder({
  searchParams,
}: {
  searchParams: PageProps<"/links/finder">["searchParams"];
}) {
  const me = await requireOnboarded();
  const sp = await searchParams;
  const fromParam = uuidParam(sp.from);
  const from = fromParam && fromParam !== me.id ? fromParam : undefined;
  const to = uuidParam(sp.to);
  const pick =
    param(sp.pick) === "from"
      ? "from"
      : param(sp.pick) === "to" || !to
        ? "to"
        : undefined;
  const q = param(sp.q)?.slice(0, 60);

  const supabase = await createClient();
  const { data: introFlag } = await supabase.from("feature_flags").select("enabled").eq("key", "intro_requests");
  const introsOn = Boolean(introFlag?.[0]?.enabled);
  const names = async (id: string | undefined) => {
    if (!id) return null;
    const { data } = await supabase.rpc("get_profile", { p_user: id });
    const p = data as { name: string | null } | null;
    return p ? (p.name ?? "Name hidden") : null;
  };
  const [fromName, toName] = await Promise.all([names(from), names(to)]);

  let hits: Hit[] = [];
  if (pick && q) {
    const { data } = await supabase.rpc("search_profiles", {
      p_query: q,
      p_limit: 10,
      p_offset: 0,
    });
    hits = (data ?? []) as Hit[];
  }

  const end = (label: string, name: string | null, which: "from" | "to") => (
    <div className={styles.end}>
      <span className={styles.endLabel}>{label}</span>
      <span className={styles.endName}>{name ?? "Pick someone"}</span>
      <Link
        className="btn btn-quiet btn-small"
        href={href({ from, to, pick: which })}
      >
        {name ? "Change" : "Pick"}
      </Link>
    </div>
  );

  return (
    <>
      <h1>Find a connection</h1>
      <ConnectionTabs current="/links/finder" />
      <p className={linking.lead}>
        See the shortest chain of links between two people, and what each pair
        has in common. People who keep their links private are never part of a
        chain.
      </p>

      <div className={styles.ends} style={{ marginTop: "var(--space-4)" }}>
        {end("From", from ? fromName : "You", "from")}
        {end("To", to ? toName : null, "to")}
      </div>

      {pick && (
        <section className={linking.section}>
          <h2>{pick === "from" ? "Start from" : "Find a path to"}</h2>
          <form className={styles.pickForm} action="/links/finder">
            {from && <input type="hidden" name="from" value={from} />}
            {to && <input type="hidden" name="to" value={to} />}
            <input type="hidden" name="pick" value={pick} />
            <input
              name="q"
              defaultValue={q}
              placeholder="Search by name"
              aria-label="Search by name"
              autoComplete="off"
            />
            <button className="btn btn-quiet" type="submit">
              Search
            </button>
          </form>
          {pick === "from" && from && (
            <p>
              <Link href={href({ to })}>Start from yourself</Link>
            </p>
          )}
          {q && hits.length === 0 && (
            <p className={linking.lead}>Nobody found by that name.</p>
          )}
          <ul className={linking.people}>
            {hits.map((h) => (
              <li key={h.id} className={linking.person}>
                <span className={linking.mini} aria-hidden="true">
                  {(h.name ?? "?")[0]?.toUpperCase()}
                </span>
                <Link
                  href={
                    pick === "from"
                      ? href({ from: h.id, to })
                      : href({ from, to: h.id })
                  }
                >
                  <div className={linking.personName}>
                    {h.id === me.id ? "You" : (h.name ?? "Name hidden")}
                  </div>
                  <div className={linking.personMeta}>
                    {[h.branch_code, h.hostel_name].filter(Boolean).join(", ")}
                  </div>
                </Link>
                <span />
              </li>
            ))}
          </ul>
        </section>
      )}

      {!pick && to && (
        <FinderRun key={`${from ?? "me"}-${to}`} to={to} from={from ?? null} introsOn={introsOn && !from} />
      )}
    </>
  );
}

export default function FinderPage({
  searchParams,
}: PageProps<"/links/finder">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Finder searchParams={searchParams} />
    </Suspense>
  );
}
