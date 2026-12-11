import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Signed URLs for avatar paths the caller may see. Storage RLS
 * (private.can_view_avatar_folder) refuses any photo hidden from this viewer,
 * so a hidden photo simply gets no URL.
 */
export async function signAvatars(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase.storage.from("avatars").createSignedUrls(unique, 60 * 60);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) out.set(item.path, item.signedUrl);
  }
  return out;
}

/** Signed URLs for post photos. Storage RLS only signs photos of posts this viewer may see. */
export async function signPostPhotos(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase.storage.from("posts").createSignedUrls(unique, 60 * 60);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) out.set(item.path, item.signedUrl);
  }
  return out;
}

/** Signed URLs for announcement images. Storage RLS only signs images of announcements this viewer may read. */
export async function signAnnouncementImages(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase.storage.from("announcement-images").createSignedUrls(unique, 60 * 60);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) out.set(item.path, item.signedUrl);
  }
  return out;
}
