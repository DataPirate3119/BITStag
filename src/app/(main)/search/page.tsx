import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { signAvatars } from "@/lib/avatars";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import styles from "./search.module.css";

export const metadata: Metadata = { title: "Search" };

const PAGE = 20;
type Hit = {
  id: string;
  name: string | null;
  photo_path: string | null;
  branch_code: string | null;
  branch_name: string | null;
  hostel_name: string | null;
  verified: boolean;
  relation: "linked" | "stranger";
};

function str(v: string | string[] | undefined) {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

async function SearchBody({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  await requireOnboarded();
  const sp = await searchParams;
  const q = str(sp.q)?.slice(0, 60);
  const branch = str(sp.branch);
  const hostel = str(sp.hostel);
  const board = str(sp.board);
  const chip = str(sp.chip);
  const page = Math.max(0, Math.min(50, Number(str(sp.page) ?? 0) || 0));

  const supabase = await createClient();
  const [branches, hostels, boards, chips] = await Promise.all([
    supabase.from("branches").select("code, name").order("sort_order"),
    supabase.from("hostels").select("id, name").order("name"),
    supabase.from("boards").select("id, name, type").order("name"),
    supabase.from("open_to_chips").select("id, label").order("sort_order"),
  ]);

  const hasQuery = Boolean(q || branch || hostel || board || chip);
  let hits: Hit[] = [];
  if (hasQuery) {
    const { data } = await supabase.rpc("search_profiles", {
      p_query: q ?? null,
      p_branch: branch ?? null,
      p_hostel: hostel ?? null,
      p_board: board ?? null,
      p_chip: chip ?? null,
      p_limit: PAGE + 1,
      p_offset: page * PAGE,
    });
    hits = (data ?? []) as Hit[];
  }
  const hasMore = hits.length > PAGE;
  hits = hits.slice(0, PAGE);
  const urls = await signAvatars(hits.map((h) => h.photo_path));

  const nextParams = new URLSearchParams();
  for (const [k, v] of Object.entries({ q, branch, hostel, board, chip })) if (v) nextParams.set(k, v);
  nextParams.set("page", String(page + 1));

  return (
    <>
      <form className={styles.form} role="search" action="/search">
        <label htmlFor="q" className="visually-hidden">Search</label>
        <input
          id="q"
          name="q"
          type="search"
          className={`input ${styles.query}`}
          defaultValue={q}
          placeholder="Name, Student ID, club, hometown, hobby"
          maxLength={60}
          autoComplete="off"
        />
        <div className={styles.filters}>
          <select name="branch" className="select" defaultValue={branch ?? ""} aria-label="Branch">
            <option value="">Any branch</option>
            {(branches.data ?? []).map((b) => (
              <option key={b.code} value={b.code}>{b.name}</option>
            ))}
          </select>
          <select name="hostel" className="select" defaultValue={hostel ?? ""} aria-label="Bhawan">
            <option value="">Any bhawan</option>
            {(hostels.data ?? []).map((h) => (
              <option key={h.id} value={h.id}>{h.name}</option>
            ))}
          </select>
          <select name="board" className="select" defaultValue={board ?? ""} aria-label="Club or department">
            <option value="">Any club or department</option>
            {(boards.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <select name="chip" className="select" defaultValue={chip ?? ""} aria-label="Open to">
            <option value="">Open to anything</option>
            {(chips.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary">Search</button>
      </form>

      {!hasQuery && (
        <div className={styles.empty}>
          <p>Look someone up by name, or browse by branch, bhawan, club or what they&apos;re open to.</p>
        </div>
      )}
      {hasQuery && q && q.length < 2 && !branch && !hostel && !board && !chip && (
        <div className={styles.empty}>
          <p>Type at least 2 letters.</p>
        </div>
      )}
      {hasQuery && hits.length === 0 && !(q && q.length < 2) && (
        <div className={styles.empty}>
          <p>No one matches that yet. Try fewer filters or another spelling.</p>
        </div>
      )}

      {hits.length > 0 && (
        <ul className={styles.results}>
          {hits.map((h) => {
            const url = h.photo_path ? urls.get(h.photo_path) : undefined;
            const name = h.name ?? "Name hidden";
            return (
              <li key={h.id}>
                <Link href={`/u/${h.id}`} className={styles.result}>
                  <span className={styles.avatar} aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                    {url ? <img src={url} alt="" /> : (h.name?.[0]?.toUpperCase() ?? "?")}
                  </span>
                  <span>
                    <span className={styles.name}>{name}</span>
                    <br />
                    <span className={styles.meta}>
                      {[h.branch_name, h.hostel_name].filter(Boolean).join(", ") || " "}
                    </span>
                  </span>
                  <span className={styles.tick}>
                    {h.relation === "linked" ? "Linked" : h.verified ? "Verified" : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && (
        <p className={styles.more}>
          <Link className="btn btn-quiet btn-small" href={`/search?${nextParams.toString()}`}>More results</Link>
        </p>
      )}
    </>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <>
      <h1 style={{ marginTop: "var(--space-6)" }}>Find someone</h1>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <SearchBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}
