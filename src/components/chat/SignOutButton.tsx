"use client";

import { useTransition } from "react";
import { signOut } from "@/app/actions";
import { releasePush } from "./PushToggle";

/** Stops this device getting your alerts, then signs out. */
export function SignOutButton() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-quiet"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await releasePush();
          await signOut();
        })
      }
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
