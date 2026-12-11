/**
 * Push rules shared by the send-push Edge Function and the unit tests.
 * Pure functions only (no Deno or Node APIs).
 *
 * Brief section 13: switch per type, quiet hours (default 11 pm to 7 am,
 * everything waits until morning), at most 3 non-message pushes a day, and
 * no private data (message text, room numbers) on the lock screen unless the
 * person turned previews on.
 */

export type PushSettings = {
  messages: boolean;
  new_links: boolean;
  intro_requests: boolean;
  announcements: boolean;
  event_reminders: boolean;
  suggestions: boolean;
  birthdays: boolean;
  wanted: boolean;
  checkins: boolean;
  fest_updates: boolean;
  board_chat: boolean;
  quiet_start: string; // "23:00:00"
  quiet_end: string; // "07:00:00"
  show_private_previews: boolean;
};

export type PushJob = {
  notification: { id: string; kind: string; payload: Record<string, unknown>; read: boolean; pushed: boolean };
  actor_name: string | null;
  message_body: string | null;
  settings: PushSettings;
  pushes_today: number;
};

type SettingKey = Exclude<keyof PushSettings, "quiet_start" | "quiet_end" | "show_private_previews">;

/** Which switch controls each kind. null: always on (safety and admin alerts). */
export const KIND_SETTING: Record<string, SettingKey | null> = {
  message: "messages",
  new_link: "new_links",
  intro_request: "intro_requests",
  announcement: "announcements",
  intro_accepted: "intro_requests",
  intro_not_accepted: "intro_requests",
  event_reminder: "event_reminders",
  event_updated: "event_reminders",
  event_cancelled: "event_reminders",
  suggestion: "suggestions",
  birthday: "birthdays",
  wanted: "wanted",
  wanted_interest: "wanted",
  wanted_accepted: "wanted",
  checkin: "checkins",
  fest_update: "fest_updates",
  recap_ready: "new_links",
  board_chat: "board_chat",
  code_auto_rotated: null,
  wingtag_auto_rotated: null,
  new_report: null,
  id_check_needed: null,
  board_without_coordinator: null,
  new_coordinator: null,
  board_key_disabled: null,
};

export const DAILY_CAP = 3;

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map((x) => Number(x));
  return (h || 0) * 60 + (m || 0);
}

/** Minutes since midnight in India (UTC+5:30, no daylight saving). */
export function istMinutes(now: Date) {
  return (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
}

export function inQuietHours(now: Date, start: string, end: string) {
  const t = istMinutes(now);
  const s = minutes(start);
  const e = minutes(end);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

export type Decision = "send" | "hold" | "skip";

export function decide(job: PushJob, now: Date): Decision {
  const n = job.notification;
  if (n.read || n.pushed) return "skip";
  const key = KIND_SETTING[n.kind];
  if (key === undefined) return "skip"; // unknown kinds stay in the feed only
  if (key !== null && !job.settings[key]) return "skip";
  if (inQuietHours(now, job.settings.quiet_start, job.settings.quiet_end)) return "hold";
  if (n.kind !== "message" && job.pushes_today >= DAILY_CAP) return "skip";
  return "send";
}

export type PushMessage = { title: string; body: string; url: string; tag: string };

export function render(job: PushJob): PushMessage {
  const n = job.notification;
  const who = job.actor_name ?? "Someone";
  const from = (n.payload.from ?? n.payload.user_id) as string | undefined;
  switch (n.kind) {
    case "message": {
      const text = job.message_body?.trim() ?? "";
      const preview = job.settings.show_private_previews && text ? (text.length > 120 ? `${text.slice(0, 117)}…` : text) : null;
      return {
        title: preview ? who : "New message",
        body: preview ?? `${who} sent you a message`,
        url: from ? `/chats/${from}` : "/chats",
        tag: `chat-${from ?? "x"}`,
      };
    }
    case "new_link":
      return { title: "New link", body: `${who} linked with you`, url: from ? `/u/${from}` : "/links", tag: `link-${from ?? n.id}` };
    case "code_auto_rotated":
      return {
        title: "Your BITStag code changed",
        body: "Someone kept entering wrong codes for you, so we changed yours.",
        url: "/tag",
        tag: "code",
      };
    case "wingtag_auto_rotated":
      return { title: "Your Wingtag changed", body: "Too many wrong tries, so it was refreshed.", url: "/wing", tag: "wingtag" };
    case "new_report":
      return { title: "New report", body: "A report is waiting for review.", url: "/admin", tag: "admin-report" };
    case "id_check_needed":
      return { title: "Student ID check", body: "A sign-up didn't match the student list.", url: "/admin/verification", tag: "admin-id" };
    case "announcement": {
      const board = typeof n.payload.board_name === "string" ? n.payload.board_name : "A board you follow";
      const title = typeof n.payload.title === "string" ? n.payload.title : "New announcement";
      return { title: board, body: title, url: n.payload.board_id ? `/boards/${n.payload.board_id}` : "/boards", tag: `ann-${n.payload.board_id ?? n.id}` };
    }
    case "new_coordinator":
      return {
        title: "New coordinator",
        body: `${who} is now a coordinator of ${typeof n.payload.board_name === "string" ? n.payload.board_name : "your board"}.`,
        url: n.payload.board_id ? `/boards/${n.payload.board_id}/manage` : "/boards",
        tag: `coord-${n.payload.board_id ?? n.id}`,
      };
    case "board_key_disabled":
      return { title: "Board key disabled", body: "A board's secret key had too many wrong tries.", url: "/admin/boards", tag: "admin-key" };
    case "board_without_coordinator":
      return { title: "Board needs a coordinator", body: "A board lost its only coordinator.", url: "/admin", tag: "admin-board" };
    case "intro_request":
      return n.payload.role === "target"
        ? { title: "Introduction", body: `${who} would like to meet you.`, url: "/intros", tag: `intro-${n.payload.request_id ?? n.id}` }
        : { title: "Introduction", body: `${who} asked you for an introduction.`, url: "/intros", tag: `intro-${n.payload.request_id ?? n.id}` };
    case "intro_accepted":
      return { title: "Introduction accepted", body: `You're now linked with ${who}.`, url: from ? `/u/${from}` : "/intros", tag: `intro-${n.payload.request_id ?? n.id}` };
    case "intro_not_accepted":
      return { title: "Introduction", body: "Your introduction request was not accepted.", url: "/intros", tag: `intro-${n.payload.request_id ?? n.id}` };
    case "board_chat": {
      const board = typeof n.payload.board_name === "string" ? n.payload.board_name : "A board";
      const id = typeof n.payload.board_id === "string" && /^[0-9a-f-]{36}$/.test(n.payload.board_id) ? n.payload.board_id : null;
      const coords = n.payload.channel === "coordinators";
      return {
        title: board,
        body: coords ? "New messages in the coordinators chat." : "New messages in the member chat.",
        url: id ? `/boards/${id}/chat${coords ? "?c=coordinators" : ""}` : "/boards",
        tag: `board-chat-${id ?? n.id}`,
      };
    }
    case "event_reminder":
    case "event_updated":
    case "event_cancelled": {
      const title = typeof n.payload.title === "string" ? n.payload.title : "An event";
      const board = typeof n.payload.board_name === "string" ? n.payload.board_name : "BITStag";
      const body =
        n.kind === "event_reminder" ? `${title} starts within the hour.` : n.kind === "event_updated" ? `${title} was changed. Check the new details.` : `${title} was cancelled.`;
      const id = typeof n.payload.event_id === "string" && /^[0-9a-f-]{36}$/.test(n.payload.event_id) ? n.payload.event_id : null;
      return { title: board, body, url: id ? `/events/${id}` : "/boards", tag: `event-${id ?? n.id}` };
    }
    case "checkin": {
      // The place is shown only with previews on, like message text.
      const place = typeof n.payload.place === "string" ? n.payload.place : null;
      return {
        title: "Open to meet",
        body: job.settings.show_private_previews && place ? `${who} is at ${place} and open to meet.` : `${who} checked in and is open to meet.`,
        url: "/",
        tag: `checkin-${from ?? n.id}`,
      };
    }
    case "fest_update":
      return {
        title: "Fest",
        body: typeof n.payload.tagline === "string" && n.payload.tagline ? n.payload.tagline : "Fest mode is on. Show you're here.",
        url: "/",
        tag: "fest",
      };
    case "recap_ready":
      return { title: "Your year in links", body: "Your recap for the year is ready. Only you can see it.", url: "/recap", tag: "recap" };
    case "wanted_interest":
      return { title: "Wanted", body: `${who} is interested in your Wanted post.`, url: "/wanted", tag: `wanted-${n.payload.post_id ?? n.id}` };
    case "wanted_accepted":
      return { title: "Wanted", body: `${who} accepted. You're now linked.`, url: from ? `/u/${from}` : "/wanted", tag: `wanted-acc-${n.payload.post_id ?? n.id}` };
    default:
      return { title: "BITStag", body: "You have a new notification.", url: "/notifications", tag: n.kind };
  }
}

export function summary(count: number): PushMessage {
  return {
    title: "BITStag",
    body: count === 1 ? "You have 1 new notification." : `You have ${count} new notifications.`,
    url: "/notifications",
    tag: "summary",
  };
}

/** Constant-time string comparison for the shared secret. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
