export type BoardType = "club" | "department";
export type BoardMemberRole = "founder" | "coordinator" | "member";

export type BoardSummary = {
  id: string;
  name: string;
  short_name: string | null;
  type: BoardType;
  status: "unclaimed" | "active";
  group_label: string | null;
  description: string | null;
  members: number;
  followers: number;
  following: boolean;
  my_role: BoardMemberRole | null;
};

export type BoardPerson = {
  id: string;
  name: string | null;
  photo_path: string | null;
  branch_code: string | null;
  is_me: boolean;
  roles: string[];
  board_role?: BoardMemberRole;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  image_path: string | null;
  created_at: string;
};

export type BoardPage = {
  id: string;
  name: string;
  short_name: string | null;
  type: BoardType;
  status: "unclaimed" | "active" | "suspended";
  group_label: string | null;
  description: string | null;
  members_count: number;
  followers_count: number;
  me: {
    role: BoardMemberRole | null;
    following: boolean;
    banned: boolean;
    pending_role: string | null;
    roles: string[];
  };
  coordinators: BoardPerson[];
  members: BoardPerson[];
  announcements: Announcement[] | null;
};

export type BoardManage = {
  my_role: BoardMemberRole;
  cap: number;
  join_code: string | null;
  join_enabled: boolean;
  join_rotated_at: string | null;
  key: { issued_at: string; disabled: boolean; revoked: boolean } | null;
  members: {
    id: string;
    name: string;
    photo_path: string | null;
    role: BoardMemberRole;
    joined_at: string;
    roles: { id: string; title: string; confirmed_until: string }[];
  }[];
  bans: { id: string; name: string; at: string }[];
  requests: { id: string; user_id: string; name: string; title: string; at: string }[];
};

export type AdminBoard = {
  id: string;
  name: string;
  short_name: string | null;
  type: BoardType;
  status: string;
  group_label: string | null;
  key: { issued_at: string; failures: number; disabled_at: string | null; revoked_at: string | null } | null;
  coordinators: { id: string; name: string; role: BoardMemberRole }[];
  members: number;
};

export type HomeAnnouncement = Announcement & {
  board: { id: string; name: string; short_name: string | null };
};

export type ProfileBoardRole = { board_id: string; board: string; title: string };

/** Up to three letters for a board's crest: its short name, else initials of its name. */
export function boardMonogram(name: string, shortName?: string | null): string {
  const s = (shortName ?? "").trim();
  if (s && s.length <= 4) return s.toUpperCase();
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(of|the|and|for|&)$/i.test(w));
  return (words.slice(0, 3).map((w) => w[0]).join("") || "?").toUpperCase();
}

/** "Founder", "Coordinator" or "Member". */
export function roleLabel(role: BoardMemberRole | null | undefined): string {
  return role === "founder" ? "Founder" : role === "coordinator" ? "Coordinator" : "Member";
}

/** Announcement image path the server accepts: <board id>/<lowercase id>.webp */
export function announcementPathOk(board: string, path: string): boolean {
  return path.startsWith(`${board}/`) && /^[0-9a-f-]{36}\/[a-z0-9-]+\.webp$/.test(path);
}

export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

export type RsvpStatus = "going" | "maybe" | "not_going";

export type BoardEvent = {
  id: string;
  board_id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  place: string | null;
  place_id: string | null;
  place_text: string | null;
  capacity: number | null;
  cancelled: boolean;
  ended: boolean;
  going: number;
  maybe: number;
  my_rsvp: RsvpStatus | null;
};

export type EventDetail = BoardEvent & {
  board: { id: string; name: string; short_name: string | null; type: BoardType };
  can_rsvp: boolean;
  is_coordinator: boolean;
  attendees: { id: string; name: string; photo_path: string | null; status: RsvpStatus }[] | null;
};

export type HomeEvent = BoardEvent & { board: { id: string; name: string; short_name: string | null } };

export type PinnedLink = { id: string; title: string; url: string; position: number };

const IST = "Asia/Kolkata";

/** "Sat 20 Dec, 6:00 pm to 8:00 pm" in campus time; the end date is shown when it differs. */
export function formatEventTime(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const day = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });
  const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).toLowerCase();
  return day(s) === day(e) ? `${day(s)}, ${time(s)} to ${time(e)}` : `${day(s)}, ${time(s)} to ${day(e)}, ${time(e)}`;
}

/** A datetime-local value ("2026-12-20T18:00") read as campus time, as an ISO string. */
export function istLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = new Date(`${local}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** An ISO time as a datetime-local value in campus time. */
export function isoToIstLocal(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
}

/** The host to show next to a pinned link, without "www.". */
export function linkDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Only plain https links with a real host name (mirrors the database check). */
export function pinnedUrlOk(url: string): boolean {
  return (
    url.length <= 2000 &&
    /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#]\S*)?$/.test(url)
  );
}

function icsText(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function icsTime(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** A one-event calendar file (RFC 5545). */
export function eventIcs(e: Pick<BoardEvent, "id" | "title" | "description" | "starts_at" | "ends_at" | "place" | "cancelled">, boardName: string, url: string, now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BITStag//Board events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@bitstag`,
    `DTSTAMP:${icsTime(now.toISOString())}`,
    `DTSTART:${icsTime(e.starts_at)}`,
    `DTEND:${icsTime(e.ends_at)}`,
    `SUMMARY:${icsText(e.title)}`,
    `DESCRIPTION:${icsText(`${boardName}${e.description ? `\n\n${e.description}` : ""}\n\n${url}`)}`,
    ...(e.place ? [`LOCATION:${icsText(e.place)}`] : []),
    `URL:${url}`,
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export type BoardChatChannel = "general" | "coordinators";

export type BoardChatView = {
  board: { id: string; name: string; short_name: string | null; type: BoardType };
  channel: BoardChatChannel;
  is_coordinator: boolean;
  can_post: boolean;
  announcement_only: boolean;
  slow_mode: number;
  muted_until: string | null;
  notify: boolean;
  members: { id: string; name: string; role: BoardMemberRole }[];
  hidden: string[];
  messages: { id: string; author_id: string | null; body: string; created_at: string }[];
};

export const SLOW_MODE_CHOICES: [number, string][] = [
  [0, "Off"],
  [10, "10 seconds"],
  [30, "30 seconds"],
  [60, "1 minute"],
  [300, "5 minutes"],
];
