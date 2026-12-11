/** Check-in and Wanted shapes (Phase 13). */
import type { PersonCard } from "@/lib/graph";

export const WANTED_CATEGORIES = [
  { id: "sports", label: "Sports" },
  { id: "study", label: "Study" },
  { id: "project", label: "Project" },
  { id: "event", label: "Event" },
  { id: "other", label: "Other" },
] as const;

export const categoryLabel = (id: string) => WANTED_CATEGORIES.find((c) => c.id === id)?.label ?? "Other";

export type CampusPlace = { id: string; name: string };

export type LinkedCheckin = PersonCard & { place: string; open_to_meet: boolean; since: string; until: string };

export type MyCheckin = { place_id: string; open_to_meet: boolean; expires_at: string } | null;

export type WantedPost = {
  id: string;
  category: string;
  body: string;
  created_at: string;
  expires_at: string;
  author: PersonCard;
  mine: boolean;
  my_interest: "pending" | "accepted" | "declined" | null;
  interests: (PersonCard & { status: "pending" | "accepted" | "declined" })[] | null;
};

/** "until 6:40 pm" in India time. */
export function untilIst(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}
