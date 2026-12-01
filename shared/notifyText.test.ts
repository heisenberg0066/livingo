import { describe, expect, it } from "vitest";
import { postedNotice, reminderNotice, reminderWindowOpen, repliedNotice, sessionPulse } from "./notifyText.ts";

describe("notification copy", () => {
  it("names a post and a reply the way the lock screen should read", () => {
    expect(postedNotice("Ammar", 2, "sv").body).toBe("Ammar posted 2 Swedish words — your turn to reply");
    expect(postedNotice("Camille", 1, "fr").body).toBe("Camille posted a French word — your turn to reply");
    expect(repliedNotice("Sara").body).toBe("Sara replied to your word");
    expect(reminderNotice(12, (3 * 60 + 40) * 60_000).body).toBe("3h 40m left to keep your 12-day streak");
  });

  it("treats the fifteen minutes after the chosen time as the evening window", () => {
    expect(reminderWindowOpen(20, 0, 20, 0)).toBe(true);
    expect(reminderWindowOpen(20, 14, 20, 0)).toBe(true);
    expect(reminderWindowOpen(20, 15, 20, 0)).toBe(false);
    expect(reminderWindowOpen(19, 59, 20, 0)).toBe(false);
    expect(reminderWindowOpen(0, 4, 23, 50)).toBe(true);
  });

  it("leaves the reply window open through the end of the following local day", () => {
    const now = new Date("2026-12-01T20:20:00.000Z");
    const pulse = sessionPulse({
      members: [
        { id: "a", timezone: "UTC", teaches: "fr", displayName: "Sara" },
        { id: "b", timezone: "UTC", teaches: "sv", displayName: "Ammar" },
      ],
      streaks: [{ id: "s", startDate: "2026-12-01", starterId: "a", createdBy: "a", dailyLimit: 1 }],
      words: [{ streakId: "s", id: "w", authorId: "a", localDate: "2026-12-01", replyText: "" }],
      viewerId: "b",
      timezone: "UTC",
      now,
    });
    expect(pulse.owes).toBe(true);
    expect(pulse.headline).toContain("Reply to Sara");
    expect(pulse.deadlineMs - now.getTime()).toBe((27 * 60 + 40) * 60_000);
  });
});
