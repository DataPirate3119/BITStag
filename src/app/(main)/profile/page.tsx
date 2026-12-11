import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AffiliationEditor } from "@/components/profile/AffiliationEditor";
import { BasicsForm } from "@/components/profile/BasicsForm";
import { OpenToChips } from "@/components/profile/OpenToChips";
import { PhotoUploader } from "@/components/profile/PhotoUploader";
import { PromptsForm } from "@/components/profile/PromptsForm";
import { TagCard } from "@/components/profile/TagCard";
import { TagEditor } from "@/components/profile/TagEditor";
import { VisibilityToggle } from "@/components/profile/VisibilityToggle";
import styles from "@/components/profile/profile.module.css";
import { loadEditorData } from "@/lib/profile-data";
import { requireOnboarded } from "@/lib/session";

export const metadata: Metadata = { title: "Your profile" };

function Section({ id, title, hint, vis, children }: {
  id: string;
  title: string;
  hint?: string;
  vis?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <div className={styles.sectionHead}>
        <h2 id={`${id}-title`}>{title}</h2>
        {vis}
      </div>
      {hint && <p className={styles.sectionHint}>{hint}</p>}
      {children}
    </section>
  );
}

async function Editor() {
  const profile = await requireOnboarded();
  const d = await loadEditorData(profile);
  const branch = d.branches.find((b) => b.code === profile.branch_code)?.name ?? null;
  const hostel = d.hostels.find((h) => h.id === profile.hostel_id)?.name ?? null;
  const vis = d.visibility;

  return (
    <>
      <TagCard
        name={profile.display_name}
        photoUrl={d.photoUrl}
        branch={branch}
        hostel={hostel}
        verification={profile.id_verification}
      >
        <PhotoUploader userId={profile.id} hasPhoto={Boolean(profile.photo_path)} />
      </TagCard>
      <p className={styles.sectionHint}>
        <Link href={`/u/${profile.id}`}>See your profile as others see it</Link>. <Link href="/badges">Your badges</Link>.{" "}
        <Link href="/recap">Your year in links</Link>.
      </p>

      <Section id="photo-visibility" title="Photo" vis={<VisibilityToggle field="photo" value={vis.photo} label="photo" />}>
        <p className={styles.sectionHint}>Your photo is resized and its location data removed before upload.</p>
      </Section>

      <BasicsForm profile={profile} visibility={vis} branches={d.branches} hostels={d.hostels} />

      <Section
        id="open-to"
        title="Open to"
        hint="Pick up to 5. They help the right people find you."
        vis={<VisibilityToggle field="open_to" value={vis.open_to} label="open-to chips" />}
      >
        <OpenToChips chips={d.chips} selected={d.openTo} />
      </Section>

      <Section
        id="ask-me-about"
        title="Ask me about"
        hint="Up to 3 short lines, 80 characters each."
        vis={<VisibilityToggle field="ask_me_about" value={vis.ask_me_about} label="ask-me-about lines" />}
      >
        <PromptsForm prompts={d.prompts} />
      </Section>

      <Section id="clubs" title="Clubs" vis={<VisibilityToggle field="clubs" value={vis.clubs} label="clubs" />}>
        <AffiliationEditor type="club" boards={d.boards} affiliations={d.affiliations} />
      </Section>

      <Section id="departments" title="Departments" vis={<VisibilityToggle field="departments" value={vis.departments} label="departments" />}>
        <AffiliationEditor type="department" boards={d.boards} affiliations={d.affiliations} />
      </Section>

      <Section id="sports" title="Sports teams" vis={<VisibilityToggle field="sports" value={vis.sports} label="sports teams" />}>
        <TagEditor kind="sport" tags={d.tags.filter((t) => t.kind === "sport")} placeholder="e.g. Basketball team" />
      </Section>

      <Section id="hobbies" title="Hobbies and interests" vis={<VisibilityToggle field="hobbies" value={vis.hobbies} label="hobbies" />}>
        <TagEditor kind="hobby" tags={d.tags.filter((t) => t.kind === "hobby")} placeholder="e.g. Badminton at SAC" />
      </Section>

      <Section
        id="privacy"
        title="Who sees what"
        hint="“Everyone” means BITS Pilani students signed in to BITStag. “Linked only” means people who linked with you using your code. Your room, CGPA, birthday and wing start as linked only."
      >
        <div className={styles.row}>
          <div className={styles.rowHead}>
            <span className="field-label">Wing</span>
            <VisibilityToggle field="wing" value={vis.wing} label="wing" />
          </div>
        </div>
      </Section>
    </>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<p className="field-hint" style={{ padding: "var(--space-8) 0" }}>Loading your profile…</p>}>
      <Editor />
    </Suspense>
  );
}
