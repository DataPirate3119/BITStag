import Link from "next/link";
import { displayName, formatBirthday, type PublicProfile } from "@/lib/public-profile";
import { firstName } from "@/lib/session";
import { TagCard } from "./TagCard";
import styles from "./profile.module.css";
import view from "./view.module.css";

function Facts({ items }: { items: [string, string | null | undefined][] }) {
  const shown = items.filter(([, v]) => v);
  if (shown.length === 0) return null;
  return (
    <dl className={view.facts}>
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChipList({ title, items }: { title: string; items: string[] | null | undefined }) {
  if (!items || items.length === 0) return null;
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      <ul className={styles.chips} style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {items.map((i) => (
          <li key={i} className={styles.chip}>
            {i}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ProfileView({
  p,
  photoUrl,
  actions,
  fest,
}: {
  p: PublicProfile;
  /** Fest badge label when this person opted in during a running fest. */
  fest?: string | null;
  photoUrl: string | null;
  /** Link, note and block controls, shown under the tag. */
  actions?: React.ReactNode;
}) {
  const name = displayName(p.name);
  return (
    <>
      <TagCard
        name={name}
        photoUrl={photoUrl}
        branch={p.branch?.name ?? null}
        hostel={p.hostel?.name ?? null}
        verification={p.verified ? "verified" : null}
        fest={fest}
      />

      {p.relation === "self" && (
        <p className={view.selfNote}>
          This is your full profile. Others see the fields you marked Everyone, and linked people also see the
          Linked only ones. <Link href="/profile">Edit profile</Link>
        </p>
      )}
      {actions}
      {!actions && p.relation === "linked" && <p className={view.linked}>You&apos;re linked{p.name ? ` with ${firstName(p.name)}` : ""}.</p>}

      {p.ask_me_about && p.ask_me_about.length > 0 && (
        <section className={styles.section}>
          <h2>Ask me about</h2>
          <ul className={view.prompts}>
            {p.ask_me_about.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      )}

      <ChipList title="Open to" items={p.open_to?.map((o) => o.label)} />

      <section className={styles.section}>
        <Facts
          items={[
            ["Student ID", p.student_id],
            ["Branch", p.branch ? `${p.branch.name} (${p.branch.code})` : null],
            ["Bhawan", p.hostel?.name],
            ["Wing", p.wing?.name],
            ["Room", p.room_number],
            ["Hometown", p.hometown],
            ["Birthday", formatBirthday(p.birthday)],
            ["CGPA", p.cgpa != null ? String(p.cgpa) : null],
          ]}
        />
      </section>

      <ChipList title="Clubs" items={p.clubs?.map((c) => c.short_name || c.name)} />
      <ChipList title="Departments" items={p.departments?.map((c) => c.short_name || c.name)} />
      <ChipList title="Sports teams" items={p.sports} />
      <ChipList title="Hobbies and interests" items={p.hobbies} />

      {p.relation === "stranger" && (
        <p className={view.hint}>Some details are only visible to people {p.name ? firstName(p.name) : "they"}&apos;ve linked with.</p>
      )}
    </>
  );
}
