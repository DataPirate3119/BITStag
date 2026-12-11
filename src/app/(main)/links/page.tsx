import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConnectionTabs } from "@/components/graph/ConnectionTabs";
import { PersonRow } from "@/components/linking/PersonRow";
import { SettingSwitch } from "@/components/linking/SettingSwitch";
import { UnblockButton } from "@/components/linking/UnblockButton";
import styles from "@/components/linking/linking.module.css";
import { signAvatars } from "@/lib/avatars";
import { tagLabel } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Links" };

const PAGE = 50;
type LinkRow = {
  id: string;
  name: string;
  photo_path: string | null;
  branch_code: string | null;
  hostel_name: string | null;
  linked_at: string;
  note_body: string | null;
  note_tag: string | null;
};

async function Links({
  searchParams,
}: {
  searchParams: PageProps<"/links">["searchParams"];
}) {
  const me = await requireOnboarded();
  const sp = await searchParams;
  const page = Math.max(0, Math.min(100, Number(sp.page) || 0));
  const supabase = await createClient();
  const [{ data: rows }, { data: blocks }, { data: settings }] =
    await Promise.all([
      supabase.rpc("my_links", { p_limit: PAGE + 1, p_offset: page * PAGE }),
      supabase.rpc("my_blocks"),
      supabase.from("profiles").select("links_hidden, receive_intros").eq("id", me.id).single(),
    ]);
  let links = (rows ?? []) as LinkRow[];
  const hasMore = links.length > PAGE;
  links = links.slice(0, PAGE);
  const urls = await signAvatars(links.map((l) => l.photo_path));
  const blocked = (blocks ?? []) as { id: string; name: string | null }[];

  return (
    <>
      <h1>Links</h1>
      <ConnectionTabs current="/links" />
      {links.length === 0 && page === 0 ? (
        <section
          className={styles.section}
          style={{ marginTop: "var(--space-4)" }}
        >
          <p>
            No links yet. Next time you meet someone at the mess or in class,
            open <Link href="/tag">My BITStag</Link> and scan each other&apos;s
            QR.
          </p>
        </section>
      ) : (
        <ul className={styles.people}>
          {links.map((l) => (
            <PersonRow
              key={l.id}
              id={l.id}
              name={l.name}
              photoUrl={l.photo_path ? (urls.get(l.photo_path) ?? null) : null}
              meta={[l.branch_code, l.hostel_name].filter(Boolean).join(", ")}
              note={
                [tagLabel(l.note_tag), l.note_body]
                  .filter(Boolean)
                  .join(": ") || null
              }
            />
          ))}
        </ul>
      )}
      {(hasMore || page > 0) && (
        <div className={styles.row} style={{ marginTop: "var(--space-4)" }}>
          {page > 0 && (
            <Link
              className="btn btn-quiet btn-small"
              href={`/links?page=${page - 1}`}
            >
              Newer links
            </Link>
          )}
          {hasMore && (
            <Link
              className="btn btn-quiet btn-small"
              href={`/links?page=${page + 1}`}
            >
              Older links
            </Link>
          )}
        </div>
      )}

      <section className={styles.section}>
        <h2>Wing</h2>
        <p>
          <Link href="/wing">See your wing and its Wingtag</Link>
        </p>
      </section>

      <section className={styles.section}>
        <h2>Privacy</h2>
        <SettingSwitch
          setting="linksHidden"
          value={Boolean(settings?.links_hidden)}
          title="Hide my links list and count"
          description="Others won't see who you're linked with or how many links you have, and you won't appear in their wing lists or connection paths."
        />
        <SettingSwitch
          setting="receiveIntros"
          value={settings?.receive_intros !== false}
          title="Take introduction requests"
          description="People can ask you to introduce them to someone you're linked with, or ask to be introduced to you. Turn off to stop all new requests."
        />
      </section>

      <section className={styles.section}>
        <h2>Blocked people</h2>
        {blocked.length === 0 ? (
          <p className={styles.lead}>You haven&apos;t blocked anyone.</p>
        ) : (
          <ul className={styles.people}>
            {blocked.map((b) => (
              <li key={b.id} className={styles.person}>
                <span className={styles.mini} aria-hidden="true">
                  {(b.name ?? "?")[0]?.toUpperCase()}
                </span>
                <span className={styles.personName}>
                  {b.name ?? "Name hidden"}
                </span>
                <UnblockButton userId={b.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function LinksPage({ searchParams }: PageProps<"/links">) {
  return (
    <Suspense fallback={<p className="field-hint">Gathering your links…</p>}>
      <Links searchParams={searchParams} />
    </Suspense>
  );
}
