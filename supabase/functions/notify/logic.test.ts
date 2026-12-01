import { describe, expect, it } from "vitest";
import { handleNotify, type NotifyDb, type NotifyMember, type NotifyPayload, type NotifySub, type NotifyWord } from "./logic.ts";
import type { PulseStreak } from "../../../shared/notifyText.ts";

const ammar: NotifyMember = {
  id: "ammar",
  pairId: "pair",
  displayName: "Ammar",
  teaches: "sv",
  timezone: "UTC",
  reminderHour: 20,
  reminderMinute: 0,
};
const sara: NotifyMember = {
  id: "sara",
  pairId: "pair",
  displayName: "Sara",
  teaches: "fr",
  timezone: "UTC",
  reminderHour: 20,
  reminderMinute: 0,
};

function db(input: { words?: NotifyWord[]; reminded?: Set<string>; subs?: NotifySub[] }): NotifyDb & { reminded: Set<string> } {
  const words = input.words ?? [];
  const reminded = input.reminded ?? new Set<string>();
  const subs = input.subs ?? [
    { memberId: "ammar", endpoint: "https://push.example/ammar", p256dh: "p", auth: "a", platform: "web" },
    { memberId: "sara", endpoint: "https://push.example/sara", p256dh: "p", auth: "a", platform: "web" },
    { memberId: "sara", endpoint: "fcm-token", p256dh: "fcm", auth: "fcm", platform: "fcm" },
  ];
  const streaks: PulseStreak[] = [{ id: "streak", startDate: "2026-12-01", starterId: "sara", createdBy: "sara", dailyLimit: 1 }];
  return {
    reminded,
    pairMembers: async () => [ammar, sara],
    allMembers: async () => [ammar, sara],
    streaks: async () => streaks,
    words: async () => words,
    subscriptions: async (ids) => subs.filter((sub) => ids.includes(sub.memberId)),
    wasReminded: async (memberId, date) => reminded.has(`${memberId}:${date}`),
    markReminded: async (memberId, date) => {
      reminded.add(`${memberId}:${date}`);
    },
  };
}

function capture() {
  const sent: { sub: NotifySub; payload: NotifyPayload }[] = [];
  return {
    sent,
    deliver: async (sub: NotifySub, payload: NotifyPayload) => {
      sent.push({ sub, payload });
    },
  };
}

describe("notify edge function", () => {
  it("tells the other person when words are posted", async () => {
    const words: NotifyWord[] = [
      { id: "w1", pairId: "pair", streakId: "streak", authorId: "sara", language: "fr", localDate: "2026-12-01", replyText: "", replyAuthorId: null },
      { id: "w2", pairId: "pair", streakId: "streak", authorId: "sara", language: "fr", localDate: "2026-12-01", replyText: "", replyAuthorId: null },
    ];
    const box = capture();
    const result = await handleNotify(
      { type: "INSERT", table: "words", record: { id: "w2", pair_id: "pair", streak_id: "streak", author_id: "sara", language: "fr", local_date: "2026-12-01", reply_text: "" } },
      db({ words }),
      box.deliver,
    );
    expect(result.sent).toBe(1);
    expect(box.sent.every((item) => item.sub.memberId === "ammar")).toBe(true);
    expect(box.sent[0]?.payload.body).toBe("Sara posted 2 French words — your turn to reply");
  });

  it("tells the poster when a reply arrives, and ignores later edits", async () => {
    const box = capture();
    const store = db({
      words: [{ id: "w1", pairId: "pair", streakId: "streak", authorId: "sara", language: "fr", localDate: "2026-12-01", replyText: "hej", replyAuthorId: "ammar" }],
    });
    const replied = await handleNotify(
      {
        type: "UPDATE",
        table: "words",
        record: { id: "w1", pair_id: "pair", streak_id: "streak", author_id: "sara", language: "fr", local_date: "2026-12-01", reply_text: "hej", reply_author_id: "ammar" },
        old_record: { reply_text: "" },
      },
      store,
      box.deliver,
    );
    expect(replied.sent).toBe(2);
    expect(box.sent.every((item) => item.sub.memberId === "sara")).toBe(true);
    expect(box.sent[0]?.payload.body).toBe("Ammar replied to your word");

    const edit = await handleNotify(
      {
        type: "UPDATE",
        table: "words",
        record: { id: "w1", pair_id: "pair", author_id: "sara", reply_text: "hejsan", reply_author_id: "ammar" },
        old_record: { reply_text: "hej" },
      },
      store,
      box.deliver,
    );
    expect(edit.sent).toBe(0);
  });

  it("sends the evening reminder only to web subscriptions, and only once", async () => {
    const box = capture();
    const store = db({
      words: [{ id: "w1", pairId: "pair", streakId: "streak", authorId: "sara", language: "fr", localDate: "2026-12-01", replyText: "", replyAuthorId: null }],
    });
    const now = new Date("2026-12-01T20:05:00.000Z");
    const first = await handleNotify({ type: "reminder" }, store, box.deliver, now);
    const second = await handleNotify({ type: "reminder" }, store, box.deliver, now);
    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(box.sent[0]?.sub.platform).toBe("web");
    expect(box.sent[0]?.sub.memberId).toBe("ammar");
    expect(box.sent[0]?.payload.body).toMatch(/left to keep your \d+-day streak/);
    expect(box.sent.some((item) => item.sub.platform === "fcm")).toBe(false);
  });
});
