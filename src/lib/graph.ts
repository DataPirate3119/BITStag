/** Shapes returned by the Phase 5 database functions (finder, links, map). */

export type PersonCard = {
  id: string;
  name: string | null;
  photo_path: string | null;
  branch_code: string | null;
  hostel_id: string | null;
  is_me: boolean;
  linked: boolean;
};

export type Shared = { kind: string; label: string };

export type FinderResult =
  | {
      status: "found";
      steps: PersonCard[];
      hops: { kind: "link" | "wingies"; shared: Shared[] }[];
    }
  | { status: "none" | "same" | "timeout" | "rate_limited" | "unavailable" };

export type ProfileLinks =
  | { hidden: true }
  | {
      hidden: false;
      count: number;
      mutuals: number;
      items: (PersonCard & { mutual: boolean })[];
    };

export type Suggestion = PersonCard & {
  mutuals: number;
  wingies: boolean;
  shared: Shared[];
};

export type ConstellationData = {
  nodes: (PersonCard & { depth: number })[];
  edges: [string, string][];
  total: number;
  truncated: boolean;
};

const KIND_LABELS: Record<string, string> = {
  hostel: "Bhawan",
  branch: "Branch",
  department: "Department",
  club: "Club",
  sport: "Sport",
  hobby: "Hobby",
  hometown: "Hometown",
  open_to: "Open to",
};

export function sharedLabel(s: Shared) {
  return `${KIND_LABELS[s.kind] ?? s.kind}: ${s.label}`;
}

export const FINDER_MESSAGES: Record<
  Exclude<FinderResult["status"], "found">,
  string
> = {
  none: "No chain of links within 6 steps. Some people keep their links private, so they can't be part of a path.",
  same: "That's the same person on both ends. Pick someone else.",
  timeout: "That search took too long. Try again in a moment.",
  rate_limited: "You've run 30 searches in the last hour. Try again later.",
  unavailable: "Finish setting up your profile to use the finder.",
};

export function displayName(p: { name: string | null; is_me?: boolean }) {
  if (p.is_me) return "You";
  return p.name ?? "Name hidden";
}
