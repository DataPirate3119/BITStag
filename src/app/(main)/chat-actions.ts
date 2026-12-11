"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export type ChatMessage = { id: string; sender_id: string; body: string; created_at: string; read_at: string | null };

const uuid = z.uuid();
const body = z.string().trim().min(1).max(2000);

/** Send a message to a linked person. RLS refuses anyone else. */
export async function sendMessage(
  to: string,
  text: string,
): Promise<{ ok: true; message: ChatMessage } | { ok: false; error: string }> {
  const me = await requireOnboarded();
  const t = body.safeParse(text);
  if (!uuid.safeParse(to).success || !t.success) return { ok: false, error: "Write something first (up to 2,000 characters)." };
  const [a, b] = me.id < to ? [me.id, to] : [to, me.id];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("direct_messages")
    .insert({ user_a: a, user_b: b, sender_id: me.id, body: t.data })
    .select("id, sender_id, body, created_at, read_at")
    .single();
  if (error) {
    if (error.code === "23514") return { ok: false, error: "You're sending messages very fast. Wait a moment." };
    return { ok: false, error: "Couldn't send. You can only message people you're linked with." };
  }
  return { ok: true, message: data as ChatMessage };
}

export async function markChatRead(other: string) {
  if (!uuid.safeParse(other).success) return;
  const supabase = await createClient();
  await supabase.rpc("mark_chat_read", { p_other: other });
  refresh();
}

export async function markNotificationsRead() {
  const supabase = await createClient();
  await supabase.rpc("mark_notifications_read");
  refresh();
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Settings = z.object({
  messages: z.boolean(),
  new_links: z.boolean(),
  intro_requests: z.boolean(),
  announcements: z.boolean(),
  event_reminders: z.boolean(),
  suggestions: z.boolean(),
  birthdays: z.boolean(),
  wanted: z.boolean(),
  checkins: z.boolean(),
  fest_updates: z.boolean(),
  board_chat: z.boolean(),
  show_private_previews: z.boolean(),
  quiet_start: time,
  quiet_end: time,
});
export type NotificationSettings = z.infer<typeof Settings>;

export async function saveNotificationSettings(s: NotificationSettings): Promise<{ ok: boolean; error?: string }> {
  const me = await requireOnboarded();
  const parsed = Settings.safeParse(s);
  if (!parsed.success) return { ok: false, error: "Check the quiet hours (use HH:MM)." };
  const supabase = await createClient();
  const { error } = await supabase.from("notification_settings").update(parsed.data).eq("user_id", me.id);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  refresh();
  return { ok: true };
}
