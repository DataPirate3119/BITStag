import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SettingSwitch } from "@/components/linking/SettingSwitch";
import styles from "@/components/linking/linking.module.css";
import { NotificationSettingsForm } from "@/components/chat/NotificationSettingsForm";
import { PushToggle } from "@/components/chat/PushToggle";
import { SignOutButton } from "@/components/chat/SignOutButton";
import { DeleteAccount } from "@/components/safety/DeleteAccount";
import type { NotificationSettings } from "@/app/(main)/chat-actions";
import { getSessionUser, requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Settings" };

const VERIFICATION: Record<string, string> = {
  verified: "Verified against the institute list",
  self_asserted: "Not verified yet",
  pending_review: "Being checked by the BITStag team",
  mismatch: "Didn't match the institute list. Email support to sort it out.",
};

async function Settings() {
  const me = await requireOnboarded();
  const user = await getSessionUser();
  const supabase = await createClient();
  const [{ data: flags }, { data: staff }, { data: notif }] = await Promise.all([
    supabase.from("profiles").select("links_hidden, rotate_code_on_link").eq("id", me.id).single(),
    supabase.rpc("my_staff_status"),
    supabase
      .from("notification_settings")
      .select(
        "messages, new_links, intro_requests, announcements, event_reminders, suggestions, birthdays, wanted, checkins, fest_updates, board_chat, show_private_previews, quiet_start, quiet_end",
      )
      .eq("user_id", me.id)
      .maybeSingle(),
  ]);
  const notifSettings = notif
    ? ({
        ...notif,
        quiet_start: String(notif.quiet_start).slice(0, 5),
        quiet_end: String(notif.quiet_end).slice(0, 5),
      } as NotificationSettings)
    : null;
  const isStaff = ((staff as { roles: string[] } | null)?.roles ?? []).length > 0;

  return (
    <>
      <h1>Settings</h1>

      <section className={styles.section} style={{ marginTop: "var(--space-4)" }}>
        <h2>Account</h2>
        <dl style={{ display: "grid", gap: "var(--space-2)", margin: 0 }}>
          <div>
            <dt className="field-hint">Signed in as</dt>
            <dd style={{ margin: 0 }}>{user?.email}</dd>
          </div>
          <div>
            <dt className="field-hint">Student ID</dt>
            <dd style={{ margin: 0 }}>
              {me.student_id ?? "Not set"}. {VERIFICATION[me.id_verification]}
            </dd>
          </div>
        </dl>
      </section>

      <section className={styles.section}>
        <h2>Privacy</h2>
        <p className={styles.lead}>
          You choose who sees each profile detail: everyone on campus, or only people you&apos;ve linked with. Change it
          next to each field on <Link href="/profile">your profile</Link>, and{" "}
          <Link href={`/u/${me.id}`}>see your profile as others see it</Link>.
        </p>
        <SettingSwitch
          setting="linksHidden"
          value={Boolean(flags?.links_hidden)}
          title="Hide my links list and count"
          description="Others won't see who you're linked with or how many links you have, and you won't appear in their wing lists or connection paths."
        />
        <SettingSwitch
          setting="rotateOnLink"
          value={Boolean(flags?.rotate_code_on_link)}
          title="New code after every link"
          description="Your BITStag code changes each time someone links with it."
        />
        <p style={{ marginTop: "var(--space-4)" }}>
          <Link href="/links">Blocked people</Link> are listed on your Links page, where you can unblock them.
        </p>
      </section>

      <section className={styles.section} id="notifications">
        <h2>Notifications</h2>
        <PushToggle />
        {notifSettings && <NotificationSettingsForm initial={notifSettings} />}
      </section>

      <section className={styles.section}>
        <h2>Help and policies</h2>
        <ul style={{ margin: 0, paddingLeft: "1.2em", display: "grid", gap: "var(--space-2)" }}>
          <li>
            <Link href="/privacy">Privacy notice</Link>: what we collect and why
          </li>
          <li>
            <Link href="/terms">Terms of use</Link>
          </li>
          {SUPPORT_EMAIL && (
            <li>
              Support: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </li>
          )}
          <li>To report someone, open their profile and tap Report.</li>
        </ul>
      </section>

      {isStaff && (
        <section className={styles.section}>
          <h2>Moderation</h2>
          <p>
            <Link href="/admin">Open the admin area</Link>
          </p>
        </section>
      )}

      <section className={styles.section}>
        <SignOutButton />
      </section>

      <section className={styles.section}>
        <h2>Delete account</h2>
        <DeleteAccount />
      </section>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="field-hint">Loading settings…</p>}>
      <Settings />
    </Suspense>
  );
}
