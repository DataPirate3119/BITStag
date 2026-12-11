import Link from "next/link";
import { Suspense } from "react";
import { EventCard } from "@/components/boards/EventCard";
import { Notice } from "@/components/boards/Notice";
import boardStyles from "@/components/boards/boards.module.css";
import { NudgeCard } from "@/components/NudgeCard";
import linkStyles from "@/components/linking/linking.module.css";
import { PersonRow } from "@/components/linking/PersonRow";
import { CheckinCard } from "@/components/social/CheckinCard";
import { Suggestions } from "@/components/graph/Suggestions";
import { PostPrint } from "@/components/posts/PostPrint";
import postStyles from "@/components/posts/posts.module.css";
import { signAnnouncementImages, signAvatars, signPostPhotos } from "@/lib/avatars";
import type { HomeAnnouncement, HomeEvent } from "@/lib/boards";
import { displayName, type Suggestion } from "@/lib/graph";
import type { Post } from "@/lib/posts";
import { firstName, requireOnboarded } from "@/lib/session";
import { type CampusPlace, type LinkedCheckin, type MyCheckin, untilIst } from "@/lib/social";
import { createClient } from "@/lib/supabase/server";
import styles from "./home.module.css";

async function Home() {
  const profile = await requireOnboarded();
  const supabase = await createClient();
  const [{ data: nudge }, { data: suggestionData }, { data: feedData }, { data: noticeData }, { data: eventData }] = await Promise.all([
    supabase.rpc("next_profile_nudge"),
    supabase.rpc("suggestions", { p_limit: 6 }),
    supabase.rpc("list_posts", { p_user: null, p_limit: 10 }),
    supabase.rpc("home_announcements", { p_limit: 5 }),
    supabase.rpc("home_events", { p_limit: 5 }),
  ]);
  const { data: flagRows } = await supabase.from("feature_flags").select("key, enabled").in("key", ["checkin_status", "wanted"]);
  const on = (k: string) => (flagRows ?? []).some((f) => f.key === k && f.enabled);
  const checkinsOn = on("checkin_status");
  const wantedOn = on("wanted");
  const [{ data: placeData }, { data: myCheckin }, { data: friendsHere }] = checkinsOn
    ? await Promise.all([
        supabase.from("campus_places").select("id, name").order("sort_order"),
        supabase.from("checkins").select("place_id, open_to_meet, expires_at").eq("user_id", profile.id).gt("expires_at", new Date().toISOString()).maybeSingle(),
        supabase.rpc("linked_checkins"),
      ])
    : [{ data: null }, { data: null }, { data: null }];
  const places = (placeData ?? []) as CampusPlace[];
  const around = (friendsHere ?? []) as LinkedCheckin[];
  const events = (eventData ?? []) as HomeEvent[];
  const notices = (noticeData ?? []) as HomeAnnouncement[];
  const people = (suggestionData ?? []) as Suggestion[];
  const feed = (feedData ?? []) as Post[];
  const [urls, photos, noticeImages] = await Promise.all([
    signAvatars([...people.map((p) => p.photo_path), ...feed.map((p) => p.author.photo_path), ...around.map((p) => p.photo_path)]),
    signPostPhotos(feed.map((p) => p.image_path)),
    signAnnouncementImages(notices.map((a) => a.image_path)),
  ]);

  return (
    <>
      <h1 className={styles.hello}>Hi, {firstName(profile.display_name)}.</h1>

      {profile.id_verification === "pending_review" && (
        <p className={styles.notice}>
          We&apos;re checking your Student ID against the institute list. You can use BITStag in the meantime; your
          profile shows &ldquo;ID check in progress&rdquo; until it&apos;s done.
        </p>
      )}

      {typeof nudge === "string" && <NudgeCard nudgeKey={nudge} />}

      <section className={styles.next}>
        <h2>What&apos;s next</h2>
        <p>
          Met someone new? Open <Link href="/tag">My BITStag</Link> and scan each other&apos;s QR to link. You can also{" "}
          <Link href="/search">find people</Link> by name, branch, bhawan or club, and join your{" "}
          <Link href="/wing">wing</Link>. Follow your clubs and departments on <Link href="/boards">Boards</Link>.
        </p>
      </section>

      {checkinsOn && (
        <section className={styles.next} aria-labelledby="checkin-heading">
          <h2 id="checkin-heading">Check in</h2>
          <CheckinCard places={places} mine={(myCheckin as MyCheckin) ?? null} />
          {around.length > 0 && (
            <>
              <h3>Your links on campus</h3>
              <ul className={linkStyles.people}>
                {around.map((c) => (
                  <PersonRow
                    key={c.id}
                    id={c.id}
                    name={displayName(c)}
                    photoUrl={c.photo_path ? (urls.get(c.photo_path) ?? null) : null}
                    meta={`${c.place}${c.open_to_meet ? ", open to meet" : ""}, until ${untilIst(c.until)}`}
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {wantedOn && (
        <section className={styles.next} aria-labelledby="wanted-heading">
          <h2 id="wanted-heading">Wanted</h2>
          <p>
            Need a badminton fourth or a study group tonight? <Link href="/wanted">See what people are looking for</Link> or post your own.
          </p>
        </section>
      )}

      {events.length > 0 && (
        <section className={styles.next} aria-labelledby="events-heading">
          <h2 id="events-heading">Coming up</h2>
          <ul className={boardStyles.events}>
            {events.map((e) => (
              <EventCard key={e.id} e={e} boardName={e.board.short_name ?? e.board.name} />
            ))}
          </ul>
        </section>
      )}

      {notices.length > 0 && (
        <section className={styles.next} aria-labelledby="notices-heading">
          <h2 id="notices-heading">From your boards</h2>
          <ul className={boardStyles.notices}>
            {notices.map((a) => (
              <Notice
                key={a.id}
                a={a}
                board={{ id: a.board.id, name: a.board.short_name ?? a.board.name }}
                imageUrl={a.image_path ? (noticeImages.get(a.image_path) ?? null) : null}
              />
            ))}
          </ul>
        </section>
      )}

      <section className={styles.next} aria-labelledby="feed-heading">
        <h2 id="feed-heading">From your links</h2>
        <p>
          <Link href="/posts/new" className="btn btn-primary btn-small">
            New post
          </Link>
        </p>
        {feed.length === 0 ? (
          <p className="field-hint">Posts from you and the people you&apos;re linked with show up here.</p>
        ) : (
          <ul className={postStyles.feed}>
            {feed.map((p) => (
              <li key={p.id}>
                <PostPrint
                  post={p}
                  photoUrl={photos.get(p.image_path) ?? null}
                  avatarUrl={p.author.photo_path ? (urls.get(p.author.photo_path) ?? null) : null}
                  linkPhoto
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <Suggestions people={people} urls={urls} />
    </>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Home />
    </Suspense>
  );
}
