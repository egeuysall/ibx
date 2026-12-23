import { describe, expect, it } from "vitest";
import { addDays, layoutDay, occurrences } from "./calendar";

const at = (day: number, hour: number, month = 11) => new Date(2026, month, day, hour).getTime();

describe("calendar", () => {
  it("repeats inside the range only, keeping the wall-clock hour", () => {
    const daily = { start: at(1, 19, 0), end: at(1, 20, 0), recurrence: "daily" as const };
    const week = occurrences(daily, at(20, 0), addDays(at(20, 0), 7));
    expect(week).toHaveLength(7);
    expect(week.every((item) => new Date(item.start).getHours() === 19)).toBe(true);
    expect(occurrences({ ...daily, recurrence: "none" }, at(20, 0), at(27, 0))).toEqual([]);
  });
  it("keeps a month-end series on the last day of short months", () => {
    const monthly = { start: at(31, 9, 0), end: at(31, 10, 0), recurrence: "monthly" as const };
    expect(occurrences(monthly, at(1, 0, 1), at(1, 0, 2)).map((item) => new Date(item.start).getDate())).toEqual([28]);
    expect(occurrences(monthly, at(1, 0, 2), at(1, 0, 3)).map((item) => new Date(item.start).getDate())).toEqual([31]);
  });
  it("puts overlapping blocks side by side", () => {
    const [a, b, c] = layoutDay([{ start: 0, end: 10 }, { start: 5, end: 15 }, { start: 20, end: 30 }]);
    expect([a.column, a.columns, b.column, b.columns, c.column, c.columns]).toEqual([0, 2, 1, 2, 0, 1]);
  });
});
