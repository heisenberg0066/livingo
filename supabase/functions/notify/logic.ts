import {
  localClock,
  postedNotice,
  reminderNotice,
  reminderWindowOpen,
  repliedNotice,
  sessionPulse,
  type PulseMember,
  type PulseStreak,
  type PulseWord,
} from "../../../shared/notifyText.ts";
import type { Language } from "../../../shared/types.ts";

export interface NotifyMember extends PulseMember {
  pairId: string;
  reminderHour: number;
  reminderMinute: number;
}

export interface NotifyWord extends PulseWord {
  pairId: string;
  language: Language;
  replyAuthorId: string | null;
}

export interface NotifySub {
  memberId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  platform: "web" | "fcm";
}

export interface NotifyPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface NotifyDb {
  pairMembers(pairId: string): Promise<NotifyMember[]>;
  allMembers(): Promise<NotifyMember[]>;
  streaks(pairId: string): Promise<PulseStreak[]>;
  words(pairId: string): Promise<NotifyWord[]>;
  subscriptions(memberIds: string[]): Promise<NotifySub[]>;
  wasReminded(memberId: string, date: string): Promise<boolean>;
  markReminded(memberId: string, date: string): Promise<void>;
}

export interface NotifyResult {
  status: number;
  sent: number;
}

function asLanguage(value: unknown, fallback: Language): Language {
  return value === "fr" || value === "sv" ? value : fallback;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function mapWord(record: Record<string, unknown>, members: NotifyMember[]): NotifyWord | null {
  const id = text(record.id);
  const pairId = text(record.pair_id);
  const authorId = text(record.author_id);
  if (!id || !pairId || !authorId) return null;
  const author = members.find((member) => member.id === authorId);
  return {
    id,
    pairId,
    streakId: text(record.streak_id),
    authorId,
    language: asLanguage(record.language, author?.teaches ?? "sv"),
    localDate: text(record.local_date).slice(0, 10),
    replyText: text(record.reply_text),
    replyAuthorId: text(record.reply_author_id) || null,
  };
}

async function deliverAll(
  subs: NotifySub[],
  payload: NotifyPayload,
  deliver: (sub: NotifySub, payload: NotifyPayload) => Promise<void>,
): Promise<number> {
  let sent = 0;
  for (const sub of subs) {
    await deliver(sub, payload);
    sent += 1;
  }
  return sent;
}

export async function handleNotify(
  body: { type?: string; table?: string; record?: Record<string, unknown> | null; old_record?: Record<string, unknown> | null },
  db: NotifyDb,
  deliver: (sub: NotifySub, payload: NotifyPayload) => Promise<void>,
  now = new Date(),
): Promise<NotifyResult> {
  if (body.type === "reminder") {
    let sent = 0;
    for (const member of await db.allMembers()) {
      const clock = localClock(member.timezone, now);
      if (!reminderWindowOpen(clock.hour, clock.minute, member.reminderHour, member.reminderMinute)) continue;
      if (await db.wasReminded(member.id, clock.date)) continue;
      const mates = await db.pairMembers(member.pairId);
      const pulse = sessionPulse({
        members: mates,
        streaks: await db.streaks(member.pairId),
        words: await db.words(member.pairId),
        viewerId: member.id,
        timezone: member.timezone,
        now,
      });
      if (!pulse.owes) continue;
      const subs = (await db.subscriptions([member.id])).filter((sub) => sub.platform !== "fcm");
      if (subs.length === 0) continue;
      sent += await deliverAll(
        subs,
        {
          ...reminderNotice(pulse.count, Math.max(0, pulse.deadlineMs - now.getTime())),
          url: "/",
          tag: `livingo-reminder-${clock.date}`,
        },
        deliver,
      );
      await db.markReminded(member.id, clock.date);
    }
    return { status: 200, sent };
  }

  if (body.table !== "words" || !body.record) return { status: 200, sent: 0 };
  const pairId = text(body.record.pair_id);
  if (!pairId) return { status: 200, sent: 0 };
  const members = await db.pairMembers(pairId);
  const word = mapWord(body.record, members);
  if (!word) return { status: 200, sent: 0 };

  if (body.type === "INSERT") {
    const words = await db.words(pairId);
    const count = Math.max(
      1,
      words.filter((item) => item.streakId === word.streakId && item.authorId === word.authorId && item.localDate === word.localDate).length,
    );
    const author = members.find((member) => member.id === word.authorId);
    const others = members.filter((member) => member.id !== word.authorId).map((member) => member.id);
    const sent = await deliverAll(
      await db.subscriptions(others),
      {
        ...postedNotice(author?.displayName ?? "Your friend", count, word.language),
        url: `/words/${word.id}`,
        tag: `livingo-post-${word.streakId}-${word.localDate}`,
      },
      deliver,
    );
    return { status: 200, sent };
  }

  if (body.type === "UPDATE") {
    const previous = text(body.old_record?.reply_text).trim();
    if (previous || !word.replyText.trim()) return { status: 200, sent: 0 };
    const replier = members.find((member) => member.id === word.replyAuthorId) ?? members.find((member) => member.id !== word.authorId);
    const sent = await deliverAll(
      await db.subscriptions([word.authorId]),
      {
        ...repliedNotice(replier?.displayName ?? "Your friend"),
        url: `/words/${word.id}`,
        tag: `livingo-reply-${word.id}`,
      },
      deliver,
    );
    return { status: 200, sent };
  }

  return { status: 200, sent: 0 };
}
