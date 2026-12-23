import type { TodoRecurrence } from "@/lib/types";

export type IcsEvent = { id: string; title: string; notes?: string | null; start: number; end: number; allDay: boolean; recurrence: TodoRecurrence };

const USER_TIMEZONE = "America/Chicago";
const DEFAULT_EVENT_HOURS = 1;
const ICS_LINE_LIMIT = 74;

function toIcsUtcDateTime(timestamp: number) {
  return new Date(timestamp)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\\n")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function foldIcsLine(line: string) {
  if (line.length <= ICS_LINE_LIMIT) {
    return line;
  }

  const segments: string[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const chunk = line.slice(cursor, cursor + ICS_LINE_LIMIT);
    if (cursor === 0) {
      segments.push(chunk);
    } else {
      segments.push(` ${chunk}`);
    }
    cursor += ICS_LINE_LIMIT;
  }

  return segments.join("\r\n");
}

function normalizeEstimatedHours(hours: number | null | undefined) {
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0) {
    return DEFAULT_EVENT_HOURS;
  }

  return Math.max(0.25, Math.min(24, Math.round(hours * 4) / 4));
}

function recurrenceToRrule(recurrence: TodoRecurrence) {
  if (recurrence === "daily") {
    return "FREQ=DAILY";
  }

  if (recurrence === "weekly") {
    return "FREQ=WEEKLY";
  }

  if (recurrence === "monthly") {
    return "FREQ=MONTHLY";
  }

  return null;
}

export function buildIcsBody(
  todos: Array<{
    _id: string;
    title: string;
    notes: string | null;
    priority?: number | null;
    estimatedHours?: number | null;
    timeBlockStart?: number | null;
    recurrence?: TodoRecurrence | null;
    createdAt: number;
  }>,
  events: IcsEvent[],
  name = "ibx schedule",
) {
  const nowStamp = toIcsUtcDateTime(Date.now());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ibx//schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    `X-WR-TIMEZONE:${USER_TIMEZONE}`,
  ];

  for (const todo of todos) {
    if (typeof todo.timeBlockStart !== "number" || todo.timeBlockStart <= 0) {
      continue;
    }

    const estimatedHours = normalizeEstimatedHours(todo.estimatedHours);
    const eventStart = todo.timeBlockStart;
    const eventEnd = Math.round(
      eventStart + estimatedHours * 60 * 60 * 1000,
    );
    const priority =
      todo.priority === 1 || todo.priority === 2 || todo.priority === 3
        ? todo.priority
        : 2;
    const recurrence = recurrenceToRrule(todo.recurrence ?? "none");
    const descriptionParts = [`p${priority}`, `hours ${estimatedHours}`];

    if (todo.notes && todo.notes.trim()) {
      descriptionParts.push(todo.notes.trim());
    }

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:ibx-todo-${escapeIcsText(todo._id)}@ibx.local`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART:${toIcsUtcDateTime(eventStart)}`);
    lines.push(`DTEND:${toIcsUtcDateTime(eventEnd)}`);
    lines.push(`SUMMARY:${escapeIcsText(todo.title)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join(" // "))}`);
    if (recurrence) {
      lines.push(`RRULE:${recurrence}`);
    }
    lines.push("STATUS:CONFIRMED");
    lines.push("TRANSP:OPAQUE");
    lines.push(`CREATED:${toIcsUtcDateTime(todo.createdAt)}`);
    lines.push("END:VEVENT");
  }

  for (const event of events) {
    const recurrence = recurrenceToRrule(event.recurrence);
    // All-day dates are written in the user's timezone, so the day does not move in another one.
    const day = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: USER_TIMEZONE }).format(time).replace(/-/g, "");
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:ibx-event-${event.id}@ibx.local`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(event.allDay ? `DTSTART;VALUE=DATE:${day(event.start)}` : `DTSTART:${toIcsUtcDateTime(event.start)}`);
    lines.push(event.allDay ? `DTEND;VALUE=DATE:${day(event.end)}` : `DTEND:${toIcsUtcDateTime(event.end)}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
    if (event.notes) lines.push(`DESCRIPTION:${escapeIcsText(event.notes)}`);
    if (recurrence) lines.push(`RRULE:${recurrence}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
