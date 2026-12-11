import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/components/linking/linking.module.css";
import { PersonRow } from "@/components/linking/PersonRow";
import { WantedForm } from "@/components/social/WantedForm";
import { WantedDecide, WantedRemove, WantedViewerActions } from "@/components/social/WantedActions";
import { signAvatars } from "@/lib/avatars";
import { displayName } from "@/lib/graph";
import { requireOnboarded } from "@/lib/session";
import { categoryLabel, untilIst, WANTED_CATEGORIES, type WantedPost } from "@/lib/social";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Wanted" };

async function Wanted({ searchParams }: { searchParams: PageProps<"/wanted">["searchParams"] }) {
  await requireOnboarded();
  const sp = await searchParams;
  const c = typeof sp.c === "string" && WANTED_CATEGORIES.some((x) => x.id === sp.c) ? sp.c : null;
  const supabase = await createClient();
  const { data: flag } = await supabase.from("feature_flags").select("enabled").eq("key", "wanted").maybeSingle();
  if (!flag?.enabled) {
    return <p className="field-hint">Wanted isn&apos;t switched on yet. Check back soon.</p>;
  }
  const { data, error } = await supabase.rpc("list_wanted", { p_category: c });
  if (error) console.error("[wanted] list_wanted failed", error);
  const posts = (data ?? []) as WantedPost[];
  const urls = await signAvatars(posts.flatMap((p) => [p.author.photo_path, ...(p.interests ?? []).map((i) => i.photo_path)]));

  return (
    <>
      <section className={styles.section} aria-labelledby="new-wanted">
        <h2 id="new-wanted">Post a request</h2>
        <WantedForm />
      </section>

      <section className={styles.section} aria-labelledby="live-wanted">
        <h2 id="live-wanted">Live now</h2>
        <nav aria-label="Categories" style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          <Link href="/wanted" className={`btn btn-small ${c === null ? "btn-primary" : "btn-quiet"}`} aria-current={c === null ? "page" : undefined}>
            All
          </Link>
          {WANTED_CATEGORIES.map((x) => (
            <Link
              key={x.id}
              href={`/wanted?c=${x.id}`}
              className={`btn btn-small ${c === x.id ? "btn-primary" : "btn-quiet"}`}
              aria-current={c === x.id ? "page" : undefined}
            >
              {x.label}
            </Link>
          ))}
        </nav>
        {error ? (
          <p className="error-text">Couldn&apos;t load Wanted posts. Refresh to try again.</p>
        ) : posts.length === 0 ? (
          <p className="field-hint">Nothing here right now. Post what you&apos;re looking for and people on campus can say they&apos;re in.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: "var(--space-4)" }}>
            {posts.map((p) => (
              <li key={p.id} className={styles.confirm}>
                <ul className={styles.people}>
                  <PersonRow
                    id={p.author.id}
                    name={p.mine ? "You" : displayName(p.author)}
                    photoUrl={p.author.photo_path ? (urls.get(p.author.photo_path) ?? null) : null}
                    meta={`${categoryLabel(p.category)}, until ${untilIst(p.expires_at)}`}
                  />
                </ul>
                <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.body}</p>
                {p.mine ? (
                  <>
                    <WantedRemove post={p.id} />
                    {(p.interests ?? []).length > 0 ? (
                      <ul className={styles.people}>
                        {(p.interests ?? []).map((i) => (
                          <PersonRow
                            key={i.id}
                            id={i.id}
                            name={displayName(i)}
                            photoUrl={i.photo_path ? (urls.get(i.photo_path) ?? null) : null}
                            meta={i.status === "pending" ? "Interested" : i.status === "accepted" ? "Accepted, linked" : "Declined"}
                            aside={i.status === "pending" ? <WantedDecide post={p.id} user={i.id} /> : undefined}
                          />
                        ))}
                      </ul>
                    ) : (
                      <p className="field-hint">No one has said they&apos;re interested yet.</p>
                    )}
                  </>
                ) : (
                  <WantedViewerActions post={p.id} interest={p.my_interest} authorName={displayName(p.author)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function WantedPage(props: PageProps<"/wanted">) {
  return (
    <>
      <h1>Wanted</h1>
      <p className="field-hint">
        Short requests for right now: a sports partner, a study group, a project teammate. Posts end after 2 or 24 hours. If you accept
        someone who&apos;s interested, you&apos;re linked and can chat.
      </p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Wanted searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
