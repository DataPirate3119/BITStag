/** Columns of public.profile_visibility that a user can switch between "public" and "linked". */
export const VISIBILITY_FIELDS = [
  "name",
  "student_id",
  "photo",
  "branch",
  "departments",
  "clubs",
  "sports",
  "hostel",
  "wing",
  "room_number",
  "cgpa",
  "hometown",
  "birthday",
  "hobbies",
  "open_to",
  "ask_me_about",
] as const;

export type VisibilityField = (typeof VISIBILITY_FIELDS)[number];
export type VisibilityMap = Record<VisibilityField, "public" | "linked">;

export const NUDGE_COPY: Record<string, { title: string; body: string; href: string }> = {
  photo: { title: "Add a photo", body: "Wingies find you faster with a face to the name.", href: "/profile#photo" },
  hostel: { title: "Which bhawan?", body: "Add your hostel so people from your bhawan can find you.", href: "/profile#about" },
  clubs: { title: "Add your clubs", body: "List the clubs and departments you're part of.", href: "/profile#clubs" },
  open_to: { title: "What are you open to?", body: "Study partner, hackathon team, PS tips: pick up to 5.", href: "/profile#open-to" },
  ask_me_about: { title: "Ask me about…", body: "Give people an easy way to start a chat.", href: "/profile#ask-me-about" },
  hobbies: { title: "Add a hobby", body: "Badminton at SAC? Late-night Nescafe runs? Add a few.", href: "/profile#hobbies" },
};
