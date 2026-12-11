import { describe, expect, it } from "vitest";
import { decide, inQuietHours, render, safeEqual, type PushJob } from "../../supabase/functions/_shared/push-rules";

const settings = {
  messages: true,
  new_links: true,
  intro_requests: true,
  announcements: true,
  event_reminders: true,
  suggestions: true,
  birthdays: true,
  wanted: false,
  checkins: false,
  fest_updates: false,
  board_chat: false,
  quiet_start: "23:00:00",
  quiet_end: "07:00:00",
  show_private_previews: false,
};
function job(kind: string, extra: Partial<PushJob> = {}): PushJob {
  return {
    notification: { id: "n1", kind, payload: { from: "u1" }, read: false, pushed: false },
    actor_name: "Ana Rao",
    message_body: "meet at room 204, Budh",
    settings,
    pushes_today: 0,
    ...extra,
  };
}
// 14:00 IST = 08:30 UTC; 00:30 IST = 19:00 UTC the day before.
const afternoon = new Date("2026-12-11T08:30:00Z");
const night = new Date("2026-12-11T19:00:00Z");

describe("push rules", () => {
  it("knows quiet hours across midnight in India time", () => {
    expect(inQuietHours(night, "23:00:00", "07:00:00")).toBe(true);
    expect(inQuietHours(afternoon, "23:00:00", "07:00:00")).toBe(false);
    expect(inQuietHours(afternoon, "13:00", "15:00")).toBe(true);
    expect(inQuietHours(afternoon, "07:00", "07:00")).toBe(false);
  });

  it("sends, holds for the morning, or skips", () => {
    expect(decide(job("message"), afternoon)).toBe("send");
    expect(decide(job("message"), night)).toBe("hold");
    expect(decide(job("wanted"), afternoon)).toBe("skip"); // off by default
    expect(decide(job("message", { settings: { ...settings, messages: false } }), afternoon)).toBe("skip");
    expect(decide(job("unknown_kind"), afternoon)).toBe("skip");
    expect(decide(job("new_link", { pushes_today: 3 }), afternoon)).toBe("skip"); // daily cap
    expect(decide(job("message", { pushes_today: 3 }), afternoon)).toBe("send"); // messages are not capped
    expect(decide(job("id_check_needed"), afternoon)).toBe("send"); // admin alerts are always on
  });

  it("never puts message text on the lock screen unless previews are on", () => {
    expect(render(job("message"))).toMatchObject({ title: "New message", body: "Ana Rao sent you a message", url: "/chats/u1" });
    expect(JSON.stringify(render(job("message")))).not.toContain("204");
    const withPreview = render(job("message", { settings: { ...settings, show_private_previews: true } }));
    expect(withPreview).toMatchObject({ title: "Ana Rao", body: "meet at room 204, Budh" });
  });

  it("keeps check-in places off the lock screen unless previews are on, and routes Wanted alerts", () => {
    const checkin = (prev: boolean) =>
      render(job("checkin", { notification: { id: "n1", kind: "checkin", payload: { user_id: "u1", place: "Library" }, read: false, pushed: false }, settings: { ...settings, show_private_previews: prev } }));
    expect(checkin(false).body).not.toContain("Library");
    expect(checkin(true).body).toContain("Library");
    expect(decide(job("wanted_interest"), afternoon)).toBe("skip"); // follows the Wanted switch, off by default
    expect(decide(job("wanted_accepted", { settings: { ...settings, wanted: true } }), afternoon)).toBe("send");
    expect(render(job("wanted_interest")).url).toBe("/wanted");
  });

  it("compares secrets safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
});
