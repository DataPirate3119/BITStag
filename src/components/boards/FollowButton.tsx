"use client";

import { useState, useTransition } from "react";
import { setFollow } from "@/app/(main)/boards/board-actions";

export function FollowButton({ board, following, name }: { board: string; following: boolean; name: string }) {
  const [on, setOn] = useState(following);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button
        type="button"
        className={on ? "btn btn-quiet btn-small" : "btn btn-primary btn-small"}
        aria-pressed={on}
        aria-label={`${on ? "Unfollow" : "Follow"} ${name}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await setFollow(board, !on);
            if (r.ok) setOn(!on);
            else setError(r.error);
          })
        }
      >
        {on ? "Following" : "Follow"}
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
