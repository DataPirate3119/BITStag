// BITStag Web Push sender (Supabase Edge Function, Deno).
//
// GET  -> {"publicKey": "..."} for the browser to subscribe. Also registers
//         this function's URL with the database (first call after deploy).
// POST -> called by the database (pg_net) with the shared secret:
//         {"notification_id": "..."}  send one alert, or hold it for quiet hours
//         {"held": true}              every 30 minutes: remove photo files of
//                                     deleted posts, then send a summary of
//                                     held alerts to people whose quiet hours
//                                     are over
//
// Uses the service role key that Supabase provides to every Edge Function;
// the VAPID keys are function secrets set by the deploy workflow.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import {
  decide,
  inQuietHours,
  render,
  safeEqual,
  summary,
  type PushJob,
  type PushMessage,
  type PushSettings,
} from "../_shared/push-rules.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://bits-tag.vercel.app";

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

let secret: string | null = null;
async function sharedSecret(): Promise<string> {
  if (secret) return secret;
  const { data, error } = await db.rpc("push_register", { p_url: `${SUPABASE_URL}/functions/v1/send-push` });
  if (error || typeof data !== "string") throw new Error("push_register failed");
  secret = data;
  return secret;
}

type Sub = { endpoint: string; p256dh: string; auth: string };

/**
 * Sends to every device. Returns whether any got it, endpoints that are gone
 * for good (404/410), and whether any failure looked temporary (worth a retry).
 */
async function deliver(subs: Sub[], msg: PushMessage) {
  let delivered = false;
  let temporary = false;
  const dead: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(msg),
          { TTL: 60 * 60 * 12, urgency: "normal", topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) },
        );
        delivered = true;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.endpoint);
        else temporary = true;
      }
    }),
  );
  return { delivered, dead, temporary };
}

async function sendOne(id: string) {
  const { data, error } = await db.rpc("push_job", { p_notification: id });
  if (error || !data) return "missing";
  const job = data as PushJob & { subscriptions: Sub[] };
  if (job.notification.pushed) return "done";
  let verdict = decide(job, new Date());
  if (verdict === "send" && job.subscriptions.length === 0) verdict = "skip";
  if (verdict !== "send") {
    await db.rpc("push_done", { p_notification: id, p_state: verdict === "hold" ? "held" : "skipped", p_dead: [] });
    return verdict;
  }
  const { delivered, dead, temporary } = await deliver(job.subscriptions, render(job));
  // A temporary failure is held, so the next summary run tries again.
  const state = delivered ? "sent" : temporary ? "held" : "failed";
  await db.rpc("push_done", { p_notification: id, p_state: state, p_dead: dead });
  return state;
}

type Held = { user_id: string; ids: string[]; count: number; settings: PushSettings; subscriptions: Sub[] };

async function sendHeld() {
  const { data } = await db.rpc("push_held");
  const now = new Date();
  let sent = 0;
  for (const h of (data ?? []) as Held[]) {
    if (inQuietHours(now, h.settings.quiet_start, h.settings.quiet_end)) continue;
    const { delivered, dead, temporary } = await deliver(h.subscriptions, summary(h.count));
    if (delivered || !temporary) {
      await db.rpc("push_mark_held", { p_ids: h.ids, p_state: delivered ? "summarized" : "failed", p_dead: dead });
    }
    // After a temporary failure nothing is recorded: they stay held for the next run.
    if (delivered) sent += 1;
  }
  return sent;
}

/** Removes photo files of deleted posts (queued by the database). */
async function cleanupFiles() {
  let removed = 0;
  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc("file_cleanup_batch", { p_limit: 100 });
    const items = (data ?? []) as { id: number; bucket: string; path: string }[];
    if (error || items.length === 0) break;
    const byBucket = new Map<string, string[]>();
    for (const it of items) byBucket.set(it.bucket, [...(byBucket.get(it.bucket) ?? []), it.path]);
    let ok = true;
    for (const [bucket, paths] of byBucket) {
      const { error: e } = await db.storage.from(bucket).remove(paths);
      if (e) ok = false;
    }
    if (!ok) break; // try again on the next run
    await db.rpc("file_cleanup_done", { p_ids: items.map((i) => i.id) });
    removed += items.length;
    if (items.length < 100) break;
  }
  return removed;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET", "Cache-Control": "max-age=300" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method === "GET") {
    try {
      await sharedSecret();
    } catch {
      // Registration is retried on the next call; the key is still useful.
    }
    return Response.json({ publicKey: VAPID_PUBLIC || null }, { headers: CORS });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const auth = req.headers.get("authorization") ?? "";
  let expected: string;
  try {
    expected = await sharedSecret();
  } catch {
    return new Response("Not ready", { status: 503 });
  }
  if (!safeEqual(auth, `Bearer ${expected}`)) return new Response("Forbidden", { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { notification_id?: string; held?: boolean };
  if (body.held) {
    // The 30-minute run: tidy deleted posts' photos, then send summaries.
    const files = await cleanupFiles().catch(() => 0);
    if (!VAPID_PUBLIC || !VAPID_PRIVATE) return Response.json({ files, result: "no_keys" });
    return Response.json({ files, sent: await sendHeld() });
  }
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return Response.json({ result: "no_keys" });
  if (typeof body.notification_id === "string" && /^[0-9a-f-]{36}$/i.test(body.notification_id)) {
    return Response.json({ result: await sendOne(body.notification_id) });
  }
  return new Response("Bad request", { status: 400 });
});
