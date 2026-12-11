"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { type BoardChatMessage, deleteBoardMessage, muteBoardMember, sendBoardMessage } from "@/app/(main)/boards/board-actions";
import chat from "@/components/chat/chat.module.css";
import { ReportForm } from "@/components/safety/ReportForm";
import type { BoardChatView } from "@/lib/boards";
import { createClient } from "@/lib/supabase/client";
import styles from "./boards.module.css";

const TZ = "Asia/Kolkata";
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });

/** A board channel, live over Supabase Realtime. RLS decides which rows reach this browser. */
export function BoardThread({ me, view }: { me: string; view: BoardChatView }) {
  const router = useRouter();
  const board = view.board.id;
  const channel = view.channel;
  const [messages, setMessages] = useState<BoardChatMessage[]>(view.messages);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: "menu" | "report" } | null>(null);
  const [pending, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const refreshed = useRef(false);

  const people = useMemo(() => new Map(view.members.map((m) => [m.id, m])), [view.members]);
  const hidden = useMemo(() => new Set(view.hidden), [view.hidden]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const supabase = createClient();
    const sub = supabase
      .channel(`board-chat:${board}:${channel}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "board_chat_messages", filter: `board_id=eq.${board}` }, (payload) => {
        const m = payload.new as BoardChatMessage & { channel: string; deleted_at: string | null };
        if (m.channel !== channel || m.deleted_at || (m.author_id && hidden.has(m.author_id))) return;
        setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, { id: m.id, author_id: m.author_id, body: m.body, created_at: m.created_at }]));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "board_chat_messages", filter: `board_id=eq.${board}` }, (payload) => {
        const id = (payload.old as { id?: string }).id;
        if (id) setMessages((cur) => cur.filter((x) => x.id !== id));
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(sub);
    };
  }, [board, channel, hidden]);

  // Someone new joined since the page loaded: fetch the member list again, once.
  const unknown = messages.some((m) => m.author_id && !people.has(m.author_id));
  useEffect(() => {
    if (unknown && !refreshed.current) {
      refreshed.current = true;
      router.refresh();
    }
  }, [unknown, router]);

  function send() {
    const body = text.trim();
    if (!body) return;
    setError(null);
    start(async () => {
      const r = await sendBoardMessage(board, channel, body);
      if (!r.ok) return setError(r.error);
      setText("");
      const m = r.data!;
      setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
    });
  }

  function remove(id: string) {
    start(async () => {
      const r = await deleteBoardMessage(id);
      if (!r.ok) return setError(r.error);
      setMessages((cur) => cur.filter((x) => x.id !== id));
      setOpen(null);
    });
  }

  function mute(user: string, minutes: number) {
    start(async () => {
      const r = await muteBoardMember(board, user, minutes);
      if (!r.ok) return setError(r.error);
      setOpen(null);
      router.refresh();
    });
  }

  const blocked = view.muted_until
    ? `You're muted here until ${timeOf(view.muted_until)}, ${dayOf(view.muted_until)}.`
    : view.announcement_only && !view.is_coordinator
      ? "Only coordinators can post here right now."
      : null;

  return (
    <div className={chat.thread} style={{ height: "calc(100dvh - 260px)" }}>
      <div />
      <div className={chat.messages} ref={listRef} aria-live="polite">
        {messages.length === 0 && (
          <p className="field-hint" style={{ alignSelf: "center", textAlign: "center" }}>
            No messages yet. {channel === "general" ? "Everyone in the board can read this channel." : "Only coordinators can read this channel."}
          </p>
        )}
        {messages.map((m, i) => {
          const d = dayOf(m.created_at);
          const showDay = i === 0 || d !== dayOf(messages[i - 1].created_at);
          const mine = m.author_id === me;
          const who = m.author_id ? people.get(m.author_id) : undefined;
          const lead = who && who.role !== "member";
          const menu = open?.id === m.id;
          const canDelete = mine || view.is_coordinator;
          const canMute = view.is_coordinator && !mine && who?.role === "member";
          return (
            <div key={m.id} style={{ display: "contents" }}>
              {showDay && <span className={chat.day}>{d}</span>}
              <div className={`${chat.bubble} ${mine ? chat.mine : chat.theirs}`}>
                {!mine && (
                  <span style={{ display: "block", fontWeight: 700, fontSize: "0.85rem" }}>
                    {who?.name ?? "Former member"}
                    {lead && <span className={styles.roleChip} style={{ marginLeft: "var(--space-2)" }}>Coordinator</span>}
                  </span>
                )}
                {m.body}
                <span className={chat.meta}>
                  {timeOf(m.created_at)}
                  <button type="button" className={chat.reportBtn} onClick={() => setOpen(menu ? null : { id: m.id, mode: "menu" })} aria-expanded={menu}>
                    {menu ? "Close" : "More"}
                  </button>
                </span>
              </div>
              {menu && open?.mode === "menu" && (
                <div className={styles.actions} style={{ alignSelf: mine ? "flex-end" : "flex-start", margin: 0 }}>
                  {!mine && (
                    <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen({ id: m.id, mode: "report" })}>
                      Report
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => remove(m.id)}>
                      Delete
                    </button>
                  )}
                  {canMute && m.author_id && (
                    <>
                      <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => mute(m.author_id!, 60)}>
                        Mute 1 hour
                      </button>
                      <button type="button" className="btn btn-quiet btn-small" disabled={pending} onClick={() => mute(m.author_id!, 1440)}>
                        Mute 1 day
                      </button>
                    </>
                  )}
                </div>
              )}
              {menu && open?.mode === "report" && (
                <div style={{ alignSelf: "stretch" }}>
                  <ReportForm kind="board_chat_message" target={m.id} name={who?.name ?? "This member"} onClose={() => setOpen(null)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {blocked ? (
        <p className="field-hint" style={{ paddingTop: "var(--space-3)", borderTop: "1px solid var(--color-line)" }}>
          {blocked}
        </p>
      ) : (
        <form
          className={chat.composer}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label htmlFor="board-chat-text" className="visually-hidden">
            Message the {channel === "general" ? "board" : "coordinators"}
          </label>
          <textarea
            id="board-chat-text"
            className="textarea"
            value={text}
            maxLength={1000}
            rows={1}
            placeholder={channel === "general" ? `Message ${view.board.short_name ?? view.board.name}` : "Message the coordinators"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={pending || !text.trim()}>
            Send
          </button>
        </form>
      )}
      {error && (
        <p className={chat.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
