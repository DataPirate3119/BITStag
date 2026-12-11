"use client";

import { useState, useTransition } from "react";
import { unblockUser } from "@/app/(main)/link-actions";

export function UnblockButton({ userId }: { userId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        className="btn btn-quiet btn-small"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await unblockUser(userId);
            if (!r.ok) setError(r.error);
          })
        }
      >
        {pending ? "Unblocking…" : "Unblock"}
      </button>
      {error && (
        <span className="error-text" role="alert">
          {" "}
          {error}
        </span>
      )}
    </span>
  );
}
