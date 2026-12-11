/** Shape returned by public.get_profile(): every field is already masked for the viewer. */
export type PublicProfile = {
  id: string;
  relation: "self" | "linked" | "stranger";
  verified: boolean;
  name: string | null;
  student_id: string | null;
  photo_path: string | null;
  branch: { code: string; name: string } | null;
  hostel: { id: string; name: string } | null;
  room_number: string | null;
  cgpa: number | null;
  hometown: string | null;
  birthday: string | { day: number; month: number } | null;
  clubs: { id: string; name: string; short_name: string | null }[] | null;
  departments: { id: string; name: string; short_name: string | null }[] | null;
  sports: string[] | null;
  hobbies: string[] | null;
  open_to: { id: string; label: string }[] | null;
  ask_me_about: string[] | null;
  wing: { id: string; name: string } | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatBirthday(b: PublicProfile["birthday"]): string | null {
  if (!b) return null;
  if (typeof b === "string") {
    const [, m, d] = b.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  }
  return `${b.day} ${MONTHS[b.month - 1]}`;
}

export function displayName(name: string | null) {
  return name ?? "Name hidden";
}
