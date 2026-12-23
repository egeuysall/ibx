import "server-only";
import type { EventInput } from "./calendar";

/** The request body as an event, or null. Ownership and time order are checked in Convex. */
export function parseEventInput(body: unknown) {
  const value = (body ?? {}) as Partial<EventInput>;
  const ids = (list: unknown) => Array.isArray(list) && list.length <= 20 && list.every((id) => typeof id === "string" && /^[a-z0-9]{20,64}$/.test(id));
  if (typeof value.title !== "string" || !value.title.trim()
    || (value.notes !== null && typeof value.notes !== "string")
    || typeof value.start !== "number" || typeof value.end !== "number" || !(value.end > value.start)
    || typeof value.allDay !== "boolean"
    || !ids([value.calendarId])
    || !["none", "daily", "weekly", "monthly"].includes(value.recurrence as string)
    || !ids(value.fileIds) || !ids(value.todoIds)) return null;
  return {
    title: value.title, notes: value.notes, start: value.start, end: value.end, allDay: value.allDay,
    calendarId: value.calendarId as never, recurrence: value.recurrence!, fileIds: value.fileIds as never, todoIds: value.todoIds as never,
  };
}
