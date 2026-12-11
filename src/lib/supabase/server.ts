import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";

/**
 * Supabase client for Server Components, Route Handlers and Server Actions,
 * acting as the signed-in user (anon key + the user's session cookie).
 */
export async function createClient() {
  // Wait for the real request first. supabase-js reads the clock (Date.now)
  // while loading the session; with Cache Components on, doing that before
  // the request stage makes Next.js abort the read, every Supabase call then
  // fails, and pages see "no profile" (the sign-in reload loop).
  await connection();
  const cookieStore = await cookies();
  return createServerClient(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The
          // session refresh in proxy.ts (Phase 1) keeps cookies current.
        }
      },
    },
  });
}
