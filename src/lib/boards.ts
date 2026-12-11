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
