"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };

const ERR: Record<string, string> = {
  unavailable: "That request isn't open any more.",
  message: "Write a short message (up to 280 characters).",
  chain: "This chain can't carry an introduction right now. Someone along it may not take intros.",
  already_linked: "You're already linked with them.",
  daily_limit: "You can ask for 3 introductions a day. Try again tomorrow.",
  pending: "You already have a request waiting for this person.",
};
const GENERIC = "That didn't work. Try again.";
const uuid = z.uuid();

async function call(fn: string, args: Record<string, unknown>): Promise<Result> {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: GENERIC };
  if (data === false) return { ok: false, error: ERR.unavailable };
  if (data && typeof data === "object" && "ok" in data && !(data as { ok: boolean }).ok) {
    return { ok: false, error: ERR[(data as { error?: string }).error ?? ""] ?? GENERIC };
  }
  refresh();
  return { ok: true };
}

export async function requestIntro(target: string, chain: string[], message: string): Promise<Result> {
  const msg = z.string().trim().min(1).max(280).safeParse(message);
  if (!msg.success) return { ok: false, error: ERR.message };
  if (!uuid.safeParse(target).success || chain.length < 1 || chain.length > 3 || !chain.every((c) => uuid.safeParse(c).success)) {
    return { ok: false, error: ERR.chain };
  }
  return call("request_intro", { p_target: target, p_chain: chain, p_message: msg.data });
}

export async function passIntro(request: string, pass: boolean): Promise<Result> {
  if (!uuid.safeParse(request).success) return { ok: false, error: GENERIC };
  return call("respond_intro_hop", { p_request: request, p_pass: pass === true });
}

export async function answerIntro(request: string, accept: boolean): Promise<Result> {
  if (!uuid.safeParse(request).success) return { ok: false, error: GENERIC };
  return call("respond_intro", { p_request: request, p_accept: accept === true });
}

export async function cancelIntro(request: string): Promise<Result> {
  if (!uuid.safeParse(request).success) return { ok: false, error: GENERIC };
  return call("cancel_intro", { p_request: request });
}
