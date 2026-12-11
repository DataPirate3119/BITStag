export type PostAuthor = { id: string; name: string | null; photo_path: string | null; is_me?: boolean };
export type Post = {
  id: string;
  image_path: string;
  caption: string | null;
  visibility: "public" | "linked";
  created_at: string;
  is_mine: boolean;
  author: PostAuthor;
};

export const CAPTION_MAX = 500;

export function postPathOk(userId: string, path: string) {
  return new RegExp(`^${userId}/[a-z0-9-]+\\.webp$`).test(path);
}

export function postDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}
