"use server";

import { z } from "zod";
import { signAvatars } from "@/lib/avatars";
import type { FinderResult } from "@/lib/graph";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const Input = z.object({ to: z.uuid(), from: z.uuid().nullable() });

/**
 * Runs the connection finder. Each call counts towards the hourly limit.
 * Returns signed photo URLs for the people in the chain (only photos the
 * caller may see get one).
 */
export async function findConnection(
  to: string,
  from: string | null,
): Promise<{ result: FinderResult; photos: Record<string, string> }> {
  await requireOnboarded();
  const parsed = Input.safeParse({ to, from });
  if (!parsed.success) return { result: { status: "none" }, photos: {} };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("find_connection", {
    p_to: parsed.data.to,
    p_from: parsed.data.from,
  });
  if (error || !data) return { result: { status: "timeout" }, photos: {} };
  const result = data as FinderResult;
  if (result.status !== "found") return { result, photos: {} };
  const urls = await signAvatars(result.steps.map((s) => s.photo_path));
  return { result, photos: Object.fromEntries(urls) };
}
