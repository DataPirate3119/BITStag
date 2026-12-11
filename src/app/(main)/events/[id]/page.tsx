import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EventCoordinatorTools } from "@/components/boards/EventCoordinatorTools";
import { RsvpButtons } from "@/components/boards/RsvpButtons";
import styles from "@/components/boards/boards.module.css";
import { PersonRow } from "@/components/linking/PersonRow";
import list from "@/components/linking/linking.module.css";
import { signAvatars } from "@/lib/avatars";
import { type EventDetail, formatEventTime } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { EventReport } from "./EventReport";

export const metadata: Metadata = { title: "Event" };

async function Event({ params }: { params: PageProps<"/events/[id]">["params"] }) {
  await requireOnboarded();
  const id = (await params).id.toLowerCase();
  const supabase = await createClient();
  const { data, error } = isUuid(id) ? await supabase.rpc("get_event", { p_event: id }) : { data: null, error: null };
  if (error) console.error("[events] get_event failed", error);
  const e = data as EventDetail | null;
  if (!e) {
    return (
      <p>
        This event isn&apos;t available. <Link href="/boards">See boards</Link>
      </p>
    );
  }
  const ended = e.ended;
  const full = e.capacity !== null && e.going >= e.capacity;
  const { data: places } = e.is_coordinator
    ? await supabase.from("campus_places").select("id, name").order("sort_order")
    : { data: null };
  const urls = await signAvatars((e.attendees ?? []).map((a) => a.photo_path));
  const counts = [`${e.going} going`, `${e.maybe} maybe`, e.capacity ? `${e.capacity} places` : null].filter(Boolean).join(", ");

  return (
    <>
      <p>
        <Link href={`/boards/${e.board.id}`}>{e.board.name}</Link>
      </p>
      <h1 style={e.cancelled ? { textDecoration: "line-through" } : undefined}>{e.title}</h1>
      {e.cancelled && <p className="error-text">This event was cancelled.</p>}
      <p className={styles.counts}>
        {formatEventTime(e.starts_at, e.ends_at)}
        {e.place ? `, ${e.place}` : ""}
      </p>
      {e.description && <p className={styles.description}>{e.description}</p>}
      <p className={styles.cardMeta}>{counts}</p>

      {!e.cancelled && !ended && (
        e.can_rsvp ? (
          <RsvpButtons event={e.id} current={e.my_rsvp} full={full} />
        ) : (
          <p className="field-hint">
            <Link href={`/boards/${e.board.id}`}>Follow {e.board.short_name ?? e.board.name}</Link> to say whether you&apos;re going.
          </p>
        )
      )}

      <div className={styles.actions}>
        {!e.cancelled && (
          <a className="btn btn-quiet btn-small" href={`/events/${e.id}/ics`} download>
            Add to calendar
          </a>
        )}
        {!e.is_coordinator && <EventReport id={e.id} boardName={e.board.name} />}
      </div>

      {e.is_coordinator && !e.cancelled && !ended && (
        <EventCoordinatorTools
          event={{
            id: e.id,
            title: e.title,
            description: e.description,
            starts_at: e.starts_at,
            ends_at: e.ends_at,
            place_id: e.place_id,
            place_text: e.place_text,
            capacity: e.capacity,
          }}
          places={places ?? []}
        />
      )}

      {e.attendees && (
        <section className={list.section} aria-labelledby="who">
          <h2 id="who">Who answered</h2>
          <p className="field-hint">Only coordinators see this list. Everyone else sees the counts.</p>
          {e.attendees.length === 0 ? (
            <p className="field-hint">No answers yet.</p>
          ) : (
            <ul className={list.people}>
              {e.attendees.map((a) => (
                <PersonRow
                  key={a.id}
                  id={a.id}
                  name={a.name}
                  photoUrl={a.photo_path ? (urls.get(a.photo_path) ?? null) : null}
                  meta={a.status === "going" ? "Going" : a.status === "maybe" ? "Maybe" : "Not going"}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Event params={params} />
    </Suspense>
  );
}
