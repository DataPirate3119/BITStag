"use client";

import { useState, useTransition } from "react";
import { cancelEvent } from "@/app/(main)/boards/board-actions";
import { EventForm } from "./EventForm";
import styles from "./boards.module.css";

type Initial = NonNullable<React.ComponentProps<typeof EventForm>["initial"]>;

export function EventCoordinatorTools({ event, places }: { event: Initial; places: { id: string; name: string }[] }) {
  const [mode, setMode] = useState<"idle" | "edit" | "cancel">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (mode === "edit") return <EventForm initial={event} places={places} onDone={() => setMode("idle")} />;
  if (mode === "cancel") {
    return (
      <div className={styles.box} role="alertdialog" aria-label="Cancel event">
        <p>Cancel this event? Everyone who said going or maybe gets a notification. This can&apos;t be undone.</p>
        {error && <p className="error-text">{error}</p>}
        <div className={styles.actions} style={{ margin: 0 }}>
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await cancelEvent(event.id);
                if (r.ok) setMode("idle");
                else setError(r.error);
              })
            }
          >
            {pending ? "Cancelling…" : "Cancel event"}
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("idle")}>
            Keep it
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.actions}>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("edit")}>
        Edit event
      </button>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => setMode("cancel")}>
        Cancel event
      </button>
    </div>
  );
}
