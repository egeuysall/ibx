export type Recurrence = "none" | "daily" | "weekly" | "monthly";
export const EVENT_COLORS = ["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8"] as const;
export type EventColor = (typeof EVENT_COLORS)[number];

export type EventInput = {
  title: string; notes: string | null; start: number; end: number; allDay: boolean;
  calendarId: string; recurrence: Recurrence; fileIds: string[]; todoIds: string[];
};
export type CalendarInfo = { id: string; name: string; color: EventColor; shareToken: string | null; url?: string | null };
export type CalendarEvent = EventInput & { id: string; meetingCode?: string };

export function startOfDay(time: number) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Calendar days, not 24h blocks, so a clock change never shifts an event by an hour. */
export function addDays(time: number, days: number) {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

export function startOfWeek(time: number) {
  return addDays(startOfDay(time), -new Date(time).getDay());
}

export function dateKey(time: number) {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function occurrenceStart(first: number, recurrence: Recurrence, index: number) {
  if (recurrence === "daily") return addDays(first, index);
  if (recurrence === "weekly") return addDays(first, index * 7);
  const date = new Date(first);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + index);
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  return date.getTime();
}

/** The occurrences of one item that overlap [from, to). */
export function occurrences(item: { start: number; end: number; recurrence: Recurrence }, from: number, to: number) {
  const length = item.end - item.start;
  if (item.recurrence === "none") {
    return item.start < to && item.end > from ? [{ start: item.start, end: item.end }] : [];
  }
  const step = { daily: 1, weekly: 7, monthly: 31 }[item.recurrence] * 86_400_000;
  // Jump close to the range instead of walking there from the first occurrence.
  let index = Math.max(0, Math.floor((from - item.end) / step) - 1);
  const found: Array<{ start: number; end: number }> = [];
  for (;; index += 1) {
    const start = occurrenceStart(item.start, item.recurrence, index);
    if (start >= to) return found;
    if (start + length > from) found.push({ start, end: start + length });
  }
}

/** Side-by-side columns for overlapping blocks: each gets its column and how many its group needs. */
export function layoutDay<T extends { start: number; end: number }>(items: T[]) {
  const placed: Array<T & { column: number; columns: number }> = [];
  let group: typeof placed = [];
  let ends: number[] = [];
  let groupEnd = 0;
  const close = () => { for (const item of group) item.columns = ends.length; group = []; ends = []; };
  for (const item of [...items].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (item.start >= groupEnd) close();
    let column = ends.findIndex((end) => end <= item.start);
    if (column < 0) column = ends.length;
    ends[column] = item.end;
    groupEnd = Math.max(groupEnd, item.end);
    const entry = { ...item, column, columns: 1 };
    group.push(entry);
    placed.push(entry);
  }
  close();
  return placed;
}
