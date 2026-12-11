"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    const supabase = createClient();
    const redirectTo = new URL("/auth/callback", window.location.origin);
    if (next !== "/") redirectTo.searchParams.set("next", next);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo.toString(),
        // A hint for Google's account picker only. The real check is in the database.
        queryParams: { hd: "pilani.bits-pilani.ac.in", prompt: "select_account" },
      },
    });
    if (error) {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={signIn} disabled={busy} style={{ width: "100%" }}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="currentColor" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z" opacity=".95" />
          <path fill="currentColor" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z" opacity=".8" />
          <path fill="currentColor" d="M10.5 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6.1z" opacity=".65" />
          <path fill="currentColor" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" opacity=".9" />
        </svg>
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      {failed && (
        <p className="error-text" role="alert">
          Google sign-in did not open. Check your connection and try again.
        </p>
      )}
    </>
  );
}
