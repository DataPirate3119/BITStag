"use client";

import { useState } from "react";
import { ReportForm } from "@/components/safety/ReportForm";

export function EventReport({ id, boardName }: { id: string; boardName: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <ReportForm kind="board_event" target={id} name={boardName} onClose={() => setOpen(false)} />;
  return (
    <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(true)}>
      Report
    </button>
  );
}
