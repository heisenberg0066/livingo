import { actionPending, computeStreak, type TurnView } from "./streak.ts";
import { addDays, localParts, zonedTimeToUtc } from "./time.ts";
import type { Language } from "./types.ts";

const LANGUAGE_NAME: Record<Language, string> = { sv: "Swedish", fr: "French" };

export interface PulseMember {
  id: string;
  timezone: string;
  teaches: Language;
  displayName: string;
}

export interface PulseStreak {
  id: string;
  startDate: string;
  starterId: string;
  createdBy: string;
  dailyLimit: number;
}

export interface PulseWord {
  streakId: string;
  id: string;
  authorId: string;
  localDate: string;
  replyText: string;
}

export interface SessionPulse {
  headline: string;
  count: number;
  deadlineMs: number;
  owes: boolean;
}

export function formatRemaining(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest}m`;
  return `${hours}h ${rest}m`;
}

export function endOfLocalDate(date: string, timeZone: string): Date {
  return zonedTimeToUtc(addDays(date, 1), 0, 0, timeZone);
}

export function deadlineForTurn(turn: TurnView, timeZone: string): Date | null {
  if (turn.kind === "post") return endOfLocalDate(turn.date, timeZone);
  if (turn.kind === "reply") return endOfLocalDate(addDays(turn.date, 1), timeZone);
  return null;
}

export function postedNotice(name: string, count: number, language: Language): { title: string; body: string } {
  const words = count === 1 ? `a ${LANGUAGE_NAME[language]} word` : `${count} ${LANGUAGE_NAME[language]} words`;
  return { title: "Livingo", body: `${name} posted ${words} — your turn to reply` };
}

export function repliedNotice(name: string): { title: string; body: string } {
  return { title: "Livingo", body: `${name} replied to your word` };
}

export function reminderNotice(count: number, remainingMs: number): { title: string; body: string } {
  return { title: "Livingo", body: `${formatRemaining(remainingMs)} left to keep your ${count}-day streak` };
}

export function reminderWindowOpen(hour: number, minute: number, reminderHour: number, reminderMinute: number): boolean {
  const nowMins = hour * 60 + minute;
  const start = reminderHour * 60 + reminderMinute;
  const end = start + 15;
  if (end < 24 * 60) return nowMins >= start && nowMins < end;
  return nowMins >= start || nowMins < end - 24 * 60;
}

export function sessionPulse(input: {
  members: PulseMember[];
  streaks: PulseStreak[];
  words: PulseWord[];
  viewerId: string;
  timezone: string;
  now: Date;
}): SessionPulse {
  const snaps = input.streaks.map((streak) =>
    computeStreak({
      startDate: streak.startDate,
      starterId: streak.starterId || streak.createdBy,
      dailyLimit: streak.dailyLimit,
      members: input.members,
      viewerId: input.viewerId,
      words: input.words
        .filter((word) => word.streakId === streak.id)
        .map((word) => ({
          id: word.id,
          authorId: word.authorId,
          localDate: word.localDate,
          replyText: word.replyText,
        })),
      now: input.now,
    }),
  );
  const pending = snaps
    .map((snap) => ({ snap, deadline: deadlineForTurn(snap.turn, input.timezone) }))
    .filter((item): item is { snap: (typeof snaps)[number]; deadline: Date } => actionPending(item.snap.turn) && item.deadline !== null)
    .sort((a, b) => a.deadline.getTime() - b.deadline.getTime());
  const chosen = pending[0];
  const display = chosen?.snap ?? [...snaps].sort((a, b) => b.count - a.count)[0];
  return {
    headline: display?.turn.headline ?? "Open Livingo",
    count: display?.count ?? 0,
    deadlineMs: chosen?.deadline.getTime() ?? 0,
    owes: Boolean(chosen),
  };
}

export function localClock(timeZone: string, now: Date): { hour: number; minute: number; date: string } {
  const parts = localParts(timeZone, now);
  return { hour: parts.hour, minute: parts.minute, date: parts.date };
}
