"use server";

import { z } from "zod";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/** The person's current BITStag code, for a card they chose to put it on. */
export async function myLiveCode(): Promise<string | null> {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_code");
  if (error) return null;
  const code = (data as { code?: string } | null)?.code;
  return typeof code === "string" ? code : null;
}

/** A board's join code, for coordinators only (board_manage returns null for anyone else). */
export async function boardJoinCode(board: string): Promise<string | null> {
  if (!z.uuid().safeParse(board).success) return null;
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("board_manage", { p_board: board });
  if (error || !data) return null;
  const m = data as { join_code?: string | null; join_enabled?: boolean };
  return m.join_enabled && m.join_code ? m.join_code : null;
}
