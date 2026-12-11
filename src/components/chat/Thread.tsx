"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { type ChatMessage, markChatRead, sendMessage } from "@/app/(main)/chat-actions";
import { ReportForm } from "@/components/safety/ReportForm";
import { createClient } from "@/lib/supabase/client";
import styles from "./chat.module.css";

const TZ = "Asia/Kolkata";
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });

/** One conversation: live updates over Supabase Realtime (RLS decides what arrives). */
export function Thread({
  me,
  other,
  otherName,
  initial,
}: {
  me: string;
  other: string;
  otherName: string;
  initial: ChatMessage[];
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);

  // Mark as read when opened and whenever a new message from them arrives.
  const lastTheirs = [...messages].reverse().find((m) => m.sender_id === other)?.id;
  useEffect(() => {
    if (lastTheirs) void markChatRead(other);
  }, [lastTheirs, other]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const supabase = createClient();
    const [a, b] = me < other ? [me, other] : [other, me];
    const channel = supabase
      .channel(`dm:${a}:${b}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages", filter: `user_a=eq.${a}` },
        (payload) => {
          const m = payload.new as ChatMessage & { user_b: string };
          if (m.user_b !== b) return;
          setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "direct_messages", filter: `user_a=eq.${a}` },
        (payload) => {
          const m = payload.new as ChatMessage & { user_b: string };
          if (m.user_b !== b) return;
          setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, read_at: m.read_at } : x)));
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [me, other]);

  function send() {
    const body = text.trim();
    if (!body) return;
    setError(null);
    start(async () => {
      const r = await sendMessage(other, body);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setText("");
      setMessages((cur) => (cur.some((x) => x.id === r.message.id) ? cur : [...cur, r.message]));
    });
  }

  return (
    <>
      <div className={styles.messages} ref={listRef} aria-live="polite">
        {messages.length === 0 && (
          <p className="field-hint" style={{ alignSelf: "center" }}>
            Say hello to {otherName}. Messages are only between the two of you.
          </p>
        )}
        {messages.map((m, i) => {
          const d = dayOf(m.created_at);
          const showDay = i === 0 || d !== dayOf(messages[i - 1].created_at);
          const mine = m.sender_id === me;
          return (
            <div key={m.id} style={{ display: "contents" }}>
              {showDay && <span className={styles.day}>{d}</span>}
              <div className={`${styles.bubble} ${mine ? styles.mine : styles.theirs}`}>
                {m.body}
                <span className={styles.meta}>
                  {timeOf(m.created_at)}
                  {mine && m.read_at ? " · Seen" : ""}
                  {!mine && (
                    <button type="button" className={styles.reportBtn} onClick={() => setReporting(m.id)}>
                      Report
                    </button>
                  )}
                </span>
              </div>
              {reporting === m.id && (
                <div style={{ alignSelf: "stretch" }}>
                  <ReportForm kind="message" target={m.id} name={otherName} onClose={() => setReporting(null)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <form
        className={styles.composer}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor="chat-text" className="visually-hidden">
          Message {otherName}
        </label>
        <textarea
          id="chat-text"
          className="textarea"
          value={text}
          maxLength={2000}
          rows={1}
          placeholder={`Message ${otherName}`}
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
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
