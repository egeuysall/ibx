import { describe, expect, it } from "vitest";
import { bookingSlots, DEFAULT_BOOKING, MEETING_MS, meetingDay, meetingState } from "./meet";

describe("meeting window", () => {
  it("opens near the start and ends 15 minutes after the first join", () => {
    const startsAt = 10_000_000;
    expect(meetingState({ startsAt, startedAt: null }, startsAt - 600_000)).toBe("early");
    expect(meetingState({ startsAt, startedAt: null }, startsAt)).toBe("open");
    expect(meetingState({ startsAt, startedAt: null }, startsAt + MEETING_MS)).toBe("ended");
    expect(meetingState({ startsAt, startedAt: startsAt + 60_000 }, startsAt + MEETING_MS)).toBe("open");
  });
  it("counts days in Chicago, not UTC", () => {
    expect(meetingDay(Date.parse("2026-12-23T03:00:00Z"))).toBe("2026-12-22");
  });
});

describe("booking slots", () => {
  it("offers only the chosen days and hours, in the owner's timezone", () => {
    const week = DEFAULT_BOOKING.week.map((_, day) => day === 3 ? { from: 16 * 60, to: 17 * 60 } : null);
    const slots = bookingSlots({ ...DEFAULT_BOOKING, week, ahead: 7 }, Date.parse("2026-12-22T18:00:00Z"));
    expect(slots.map((slot) => new Date(slot).toISOString())).toEqual(["2026-12-23T22:00:00.000Z", "2026-12-23T22:30:00.000Z"]);
  });
});
