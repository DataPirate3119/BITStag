import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BoardControls } from "@/components/boards/BoardControls";
import { EventCard } from "@/components/boards/EventCard";
import { PinnedLinks } from "@/components/boards/PinnedLinks";
import { Crest } from "@/components/boards/Crest";
import { Notice } from "@/components/boards/Notice";
import { NoticeControls } from "@/components/boards/NoticeControls";
import styles from "@/components/boards/boards.module.css";
import { PersonRow } from "@/components/linking/PersonRow";
import list from "@/components/linking/linking.module.css";
import { signAnnouncementImages, signAvatars } from "@/lib/avatars";
import { type BoardEvent, type BoardPage, type BoardPerson, type PinnedLink, roleLabel } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Board" };

function Roles({ roles }: { roles: string[] }) {
  if (roles.length === 0) return null;
  return (
    <>
      {roles.map((r) => (
        <span key={r} className={styles.roleChip}>
          {r}
        </span>
      ))}
    </>
  );
}

function People({ people, urls }: { people: BoardPerson[]; urls: Map<string, string> }) {
  return (
    <ul className={list.people}>
      {people.map((p) => (
        <PersonRow
          key={p.id}
          id={p.id}
          name={p.is_me ? `${p.name ?? "You"} (you)` : p.name}
          photoUrl={p.photo_path ? (urls.get(p.photo_path) ?? null) : null}
          meta={p.board_role ? roleLabel(p.board_role) : null}
          aside={<span><Roles roles={p.roles} /></span>}
        />
      ))}
    </ul>
  );
}

async function Board({ params }: { params: PageProps<"/boards/[id]">["params"] }) {
  await requireOnboarded();
  const id = (await params).id.toLowerCase();
  const supabase = await createClient();
  const { data, error } = isUuid(id) ? await supabase.rpc("board_page", { p_board: id }) : { data: null, error: null };
  if (error) console.error("[boards] board_page failed", error);
  const b = data as BoardPage | null;
  if (!b) {
    return (
      <p>
        This board isn&apos;t available. <Link href="/boards">See all boards</Link>
      </p>
    );
  }
  const coordinator = b.me.role === "founder" || b.me.role === "coordinator";
  const [{ data: eventData }, { data: pinData }, { data: chatFlag }] = await Promise.all([
    supabase.rpc("board_events_list", { p_board: b.id, p_past: false, p_limit: 10 }),
    supabase.from("pinned_links").select("id, title, url, position").eq("board_id", b.id).order("position").order("created_at"),
    supabase.from("feature_flags").select("enabled").eq("key", "board_chat"),
  ]);
  const chatOn = Boolean(chatFlag?.[0]?.enabled) && b.me.role !== null && b.status === "active";
  const events = (eventData ?? []) as BoardEvent[];
  const pins = (pinData ?? []) as PinnedLink[];
  const people = [...b.coordinators, ...b.members];
  const [urls, images] = await Promise.all([
    signAvatars(people.map((p) => p.photo_path)),
    signAnnouncementImages((b.announcements ?? []).map((a) => a.image_path)),
  ]);
  const counts = [
    b.type === "club" ? "Club" : "Department",
    b.status === "unclaimed" ? "not claimed yet" : `${b.members_count} ${b.members_count === 1 ? "member" : "members"}`,
    `${b.followers_count} following`,
  ].join(", ");

  return (
    <>
      <header className={styles.header}>
        <Crest name={b.name} shortName={b.short_name} type={b.type} large />
        <div>
          <h1>{b.name}</h1>
          <div className={styles.counts}>{counts}</div>
          {b.me.roles.length > 0 && (
            <div>
              <Roles roles={b.me.roles} />
            </div>
          )}
        </div>
      </header>
      {b.description && <p className={styles.description}>{b.description}</p>}
      {b.status === "suspended" && <p className="error-text">This board is paused by the BITStag team.</p>}

      {chatOn && (
        <p style={{ margin: "var(--space-4) 0 0" }}>
          <Link href={`/boards/${b.id}/chat`} className="btn btn-primary btn-small">
            Open member chat
          </Link>
        </p>
      )}
      <BoardControls board={b} />

      {pins.length > 0 && (
        <section className={list.section} aria-labelledby="pins">
          <h2 id="pins">Links</h2>
          <PinnedLinks links={pins} boardName={b.name} />
        </section>
      )}

      {(events.length > 0 || coordinator) && b.status === "active" && (
        <section className={list.section} aria-labelledby="events">
          <h2 id="events">Coming up</h2>
          {events.length === 0 ? (
            <p className="field-hint">
              No events planned. Create one from <Link href={`/boards/${b.id}/manage`}>Manage board</Link>.
            </p>
          ) : (
            <ul className={styles.events}>
              {events.map((e) => (
                <EventCard key={e.id} e={e} />
              ))}
            </ul>
          )}
        </section>
      )}

      <section className={list.section} aria-labelledby="notices">
        <h2 id="notices">Announcements</h2>
        {b.announcements === null ? (
          <p className="field-hint">Follow this board to see its announcements here and on your Home page.</p>
        ) : b.announcements.length === 0 ? (
          <p className="field-hint">
            Nothing posted yet.{coordinator && <> Post the first one from <Link href={`/boards/${b.id}/manage`}>Manage board</Link>.</>}
          </p>
        ) : (
          <ul className={styles.notices}>
            {b.announcements.map((a) => (
              <Notice key={a.id} a={a} imageUrl={a.image_path ? (images.get(a.image_path) ?? null) : null}>
                <NoticeControls id={a.id} boardName={b.name} canDelete={coordinator} />
              </Notice>
            ))}
          </ul>
        )}
      </section>

      {b.coordinators.length > 0 && (
        <section className={list.section} aria-labelledby="coordinators">
          <h2 id="coordinators">Coordinators</h2>
          <People people={b.coordinators} urls={urls} />
        </section>
      )}

      {b.status !== "unclaimed" && (
        <section className={list.section} aria-labelledby="members">
          <h2 id="members">Members</h2>
          {b.members.length === 0 ? (
            <p className="field-hint">Members show here when their profile shows their {b.type === "club" ? "clubs" : "departments"} publicly.</p>
          ) : (
            <People people={b.members} urls={urls} />
          )}
        </section>
      )}
    </>
  );
}

export default function BoardRoute({ params }: PageProps<"/boards/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Board params={params} />
    </Suspense>
  );
}
