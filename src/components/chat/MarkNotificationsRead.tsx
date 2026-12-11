"use client";

import { useEffect } from "react";
import { markNotificationsRead } from "@/app/(main)/chat-actions";

/** Clears the bell badge once the feed has been shown. */
export function MarkNotificationsRead() {
  useEffect(() => {
    const t = setTimeout(() => void markNotificationsRead(), 1200);
    return () => clearTimeout(t);
  }, []);
  return null;
}
