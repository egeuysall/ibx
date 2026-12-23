/**
 * One list of what ibx can do. The CLI and the hosted MCP server (/api/mcp) both run it.
 * No runtime imports: the Next app bundles this file too.
 */
export type Input = Record<string, unknown>;
type Field = { type: "string" | "number" | "boolean"; description: string; required?: boolean };
/** How to reach the ibx API as one key: the CLI uses HTTP with retries, the server calls itself. */
export type Client = { baseUrl: string; call: <T = unknown>(url: string, method?: string, body?: unknown) => Promise<T> };
export type Operation = {
  name: string;
  description: string;
  fields: Record<string, Field>;
  run: (client: Client, input: Input) => Promise<unknown>;
};

export class InputError extends Error {}
const invalid = (message: string) => new InputError(message);
const text = (value: unknown) => typeof value === "string" ? value : undefined;
const path = (value: unknown) => encodeURIComponent(String(value));
const flag = (value: unknown) => value === undefined ? undefined : value === true || value === "true" || value === "on";
const ids = (value: unknown) => value === undefined ? undefined : String(value).split(",").map((id) => id.trim()).filter(Boolean);

/** ISO 8601 ("2026-12-23T16:00") in local time, or milliseconds. */
export function time(value: unknown, field: string) {
  const parsed = typeof value === "number" ? value : /^\d+$/.test(String(value)) ? Number(value) : Date.parse(String(value));
  if (!Number.isFinite(parsed)) throw invalid(`${field} must be a date and time such as 2026-12-23T16:00.`);
  return parsed;
}

type Booking = { timezone: string; week: Array<{ from: number; to: number } | null>; gap: number; notice: number; ahead: number; calendarId?: string };
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Days named with `days` become the available ones; `from` and `to` set their hours, or every available day's. */
export function bookingChange(current: Booking, input: Input): Booking {
  const clock = (value: unknown) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value));
    if (!match) throw invalid("Times look like 09:00.");
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const days = text(input.days)?.toLowerCase().split(",").map((day) => DAY_NAMES.indexOf(day.trim().slice(0, 3)));
  if (days?.includes(-1)) throw invalid("Days look like mon,tue,fri.");
  const week = current.week.map((window, day) => {
    if (days && !days.includes(day)) return null;
    const base = window ?? (days ? { from: 540, to: 1020 } : null);
    return base && { from: input.from === undefined ? base.from : clock(input.from), to: input.to === undefined ? base.to : clock(input.to) };
  });
  const number = (key: "gap" | "notice" | "ahead") => input[key] === undefined ? current[key] : Number(input[key]);
  return { week, gap: number("gap"), notice: number("notice"), ahead: number("ahead"), timezone: text(input.timezone) ?? current.timezone, calendarId: text(input.calendar) ?? current.calendarId };
}

type Event = { id: string; title: string; notes: string | null; start: number; end: number; allDay: boolean; calendarId: string; recurrence: string; fileIds: string[]; todoIds: string[]; meetingCode?: string };

async function listEvents(client: Client, from: number, to: number) {
  const { events } = await client.call<{ events: Event[] }>(`/api/events?before=${to}`);
  return events.filter((event) => event.recurrence !== "none" || event.end > from);
}

async function eventBody(client: Client, input: Input, current?: Event) {
  const start = input.start === undefined ? current?.start : time(input.start, "start");
  if (start === undefined) throw invalid("start is required.");
  const length = input.minutes !== undefined ? Number(input.minutes) * 60_000 : current ? current.end - current.start : 3_600_000;
  const end = input.end !== undefined ? time(input.end, "end") : start + length;
  let calendarId = text(input.calendar) ?? current?.calendarId;
  if (!calendarId) calendarId = (await client.call<{ calendars: Array<{ id: string }> }>("/api/calendars")).calendars[0]?.id;
  const title = text(input.title) ?? current?.title;
  if (!title) throw invalid("title is required.");
  return {
    title, notes: text(input.notes) ?? current?.notes ?? null, start, end, calendarId,
    allDay: flag(input.allDay) ?? current?.allDay ?? false, recurrence: text(input.repeat) ?? current?.recurrence ?? "none",
    fileIds: ids(input.files) ?? current?.fileIds ?? [], todoIds: ids(input.todos) ?? current?.todoIds ?? [], ...(flag(input.meet) ? { meet: true } : {}),
  };
}

const id = { type: "string", description: "id", required: true } as const;
const code = { type: "string", description: "meeting code", required: true } as const;
const eventFields = {
  start: { type: "string", description: "start, such as 2026-12-23T16:00" },
  end: { type: "string", description: "end; or give minutes" },
  minutes: { type: "number", description: "length in minutes (default 60)" },
  calendar: { type: "string", description: "calendar id (default: your first)" },
  notes: { type: "string", description: "notes" },
  repeat: { type: "string", description: "none, daily, weekly or monthly" },
  allDay: { type: "boolean", description: "lasts the whole day" },
  files: { type: "string", description: "file ids to attach, comma separated; replaces the current ones" },
  todos: { type: "string", description: "todo ids to attach, comma separated; replaces the current ones" },
} satisfies Record<string, Field>;

export const OPERATIONS: Operation[] = [
  { name: "calendar_list", description: "List calendars with their public share links.", fields: {},
    run: async (client) => {
      const { calendars } = await client.call<{ calendars: Array<{ id: string; name: string; color: string; url: string | null; shareToken: string | null }> }>("/api/calendars");
      return calendars.map(({ id, name, color, url }) => ({ id, name, color, url }));
    } },
  { name: "calendar_add", description: "Create a calendar.", fields: { name: { type: "string", description: "name", required: true }, color: { type: "string", description: "gray shade g1 to g8" } },
    run: (client, input) => client.call("/api/calendars", "POST", { name: input.name, color: text(input.color) ?? "g1" }) },
  { name: "calendar_update", description: "Rename or recolor a calendar.", fields: { id, name: { type: "string", description: "new name" }, color: { type: "string", description: "gray shade g1 to g8" } },
    run: (client, input) => client.call(`/api/calendars/${path(input.id)}`, "PATCH", { name: text(input.name), color: text(input.color) }) },
  { name: "calendar_share", description: "Turn on a calendar's public read-only link and return it.", fields: { id },
    run: async (client, input) => {
      await client.call(`/api/calendars/${path(input.id)}`, "PATCH", { shared: true });
      const list = await OPERATIONS[0].run(client, {}) as Array<{ id: string; url: string | null }>;
      return { url: list.find((calendar) => calendar.id === input.id)?.url ?? null };
    } },
  { name: "calendar_unshare", description: "Turn off a calendar's public link.", fields: { id },
    run: (client, input) => client.call(`/api/calendars/${path(input.id)}`, "PATCH", { shared: false }) },
  { name: "calendar_delete", description: "Delete a calendar. Its events move to another calendar.", fields: { id },
    run: (client, input) => client.call(`/api/calendars/${path(input.id)}`, "DELETE") },
  { name: "event_list", description: "List events. Defaults to the next 7 days; a repeating event appears once.", fields: { from: { type: "string", description: "start of range" }, to: { type: "string", description: "end of range" } },
    run: async (client, input) => {
      const from = input.from === undefined ? new Date().setHours(0, 0, 0, 0) : time(input.from, "from");
      const events = await listEvents(client, from, input.to === undefined ? from + 7 * 86_400_000 : time(input.to, "to"));
      return events.map((event) => ({ ...event, start: new Date(event.start).toISOString(), end: new Date(event.end).toISOString() }));
    } },
  { name: "event_add", description: "Add an event. With meet=true it is a 15 minute video meeting.", fields: { title: { type: "string", description: "title", required: true }, ...eventFields, start: { ...eventFields.start, required: true }, meet: { type: "boolean", description: "make it a video meeting" } },
    run: async (client, input) => client.call("/api/events", "POST", await eventBody(client, input)) },
  { name: "event_update", description: "Change an event. Only what you pass changes.", fields: { id, title: { type: "string", description: "title" }, ...eventFields },
    run: async (client, input) => {
      const current = (await listEvents(client, 0, Date.now() + 3 * 366 * 86_400_000)).find((event) => event.id === input.id);
      if (!current) throw invalid("Event not found.");
      return client.call(`/api/events/${path(input.id)}`, "PUT", await eventBody(client, input, current));
    } },
  { name: "event_delete", description: "Delete an event.", fields: { id }, run: (client, input) => client.call(`/api/events/${path(input.id)}`, "DELETE") },
  { name: "event_share", description: "Make a public link to one event.", fields: { id }, run: (client, input) => client.call(`/api/events/${path(input.id)}/share`, "POST", {}) },
  { name: "event_unshare", description: "Turn off an event's public link.", fields: { id }, run: (client, input) => client.call(`/api/events/${path(input.id)}/share`, "DELETE") },
  { name: "meet_list", description: "Upcoming and past meetings, how many are left today, and booking status.", fields: {}, run: (client) => client.call("/api/meet") },
  { name: "meet_start", description: "Start an instant 15 minute video meeting and return its link.", fields: {}, run: (client) => client.call("/api/meet", "POST", {}) },
  { name: "meet_schedule", description: "Schedule a meeting in the calendar.", fields: { title: { type: "string", description: "title", required: true }, start: { ...eventFields.start, required: true }, calendar: eventFields.calendar, notes: eventFields.notes },
    run: async (client, input) => client.call("/api/events", "POST", await eventBody(client, { ...input, meet: true })) },
  { name: "meet_end", description: "End a meeting for everyone.", fields: { code }, run: (client, input) => client.call(`/api/meet/${path(input.code)}`, "DELETE") },
  { name: "meet_summary", description: "A finished meeting's AI bullet-point summary, writing it if needed.", fields: { code }, run: (client, input) => client.call(`/api/meet/${path(input.code)}/notes`) },
  { name: "meet_history", description: "A past meeting's recordings, chat, transcript and summary.", fields: { code }, run: (client, input) => client.call(`/api/meet/${path(input.code)}/record`) },
  { name: "meet_record", description: "Turn a meeting's AI summary on or off.", fields: { code, on: { type: "boolean", description: "false stops writing down what is said", required: true } },
    run: (client, input) => client.call(`/api/meet/${path(input.code)}`, "PATCH", { notes: flag(input.on) }) },
  { name: "meet_todo", description: "Create a todo from a meeting's summary.", fields: { code }, run: (client, input) => client.call(`/api/meet/${path(input.code)}/notes`, "POST", {}) },
  { name: "meet_booking", description: "Read or change booking: whether anyone can book you, when you are free, and which calendar bookings go to. Pass nothing to just read.",
    fields: {
      on: { type: "boolean", description: "let anyone book from your public meet page" },
      days: { type: "string", description: "available days, such as mon,tue,fri" },
      from: { type: "string", description: "start of those days, HH:MM" },
      to: { type: "string", description: "end of those days, HH:MM" },
      gap: { type: "number", description: "minutes kept free around anything on your calendar" },
      notice: { type: "number", description: "hours of warning needed" },
      ahead: { type: "number", description: "how many days ahead can be booked, up to 60" },
      calendar: { type: "string", description: "calendar id that bookings go to" },
      timezone: { type: "string", description: "such as America/Chicago" },
    },
    run: async (client, input) => {
      const home = await client.call<{ booking: boolean; settings: Booking }>("/api/meet");
      if (!Object.keys(input).length) return { booking: home.booking, ...home.settings };
      const on = flag(input.on);
      const settings = bookingChange(home.settings, input);
      await client.call("/api/meet", "PATCH", { booking: on, settings });
      return { booking: on ?? home.booking, ...settings };
    } },
  { name: "todo_list", description: "List todos.", fields: {}, run: (client) => client.call("/api/todos") },
  { name: "todo_add", description: "Add a todo.", fields: { title: { type: "string", description: "title", required: true }, notes: { type: "string", description: "notes" }, dueDate: { type: "string", description: "YYYY-MM-DD" } },
    run: (client, input) => client.call("/api/todos", "POST", { title: input.title, notes: text(input.notes), dueDate: text(input.dueDate) }) },
  { name: "todo_update", description: "Change a todo. Only what you pass changes.", fields: { id, title: { type: "string", description: "title" }, notes: { type: "string", description: "notes" }, status: { type: "string", description: "open or done" } },
    run: (client, input) => client.call(`/api/todos/${path(input.id)}`, "PATCH", { title: text(input.title), notes: text(input.notes), status: text(input.status) }) },
  { name: "todo_delete", description: "Delete a todo.", fields: { id }, run: (client, input) => client.call(`/api/todos/${path(input.id)}`, "DELETE") },
  { name: "todo_done", description: "Mark a todo done.", fields: { id }, run: (client, input) => client.call(`/api/todos/${path(input.id)}`, "PATCH", { status: "done" }) },
  { name: "todo_block", description: "Put a todo on the calendar as a time block.", fields: { id, start: { type: "string", description: "start", required: true }, hours: { type: "number", description: "length in hours, default 1" } },
    run: (client, input) => client.call(`/api/todos/${path(input.id)}`, "PATCH", { timeBlockStart: time(input.start, "start"), estimatedHours: Number(input.hours ?? 1) }) },
  { name: "search", description: "Search todos, events, meeting summaries, and file names and contents.", fields: { query: { type: "string", description: "words that must all appear", required: true } },
    run: async (client, input) => {
      // Reads a few new files first; a read-only key skips this.
      await client.call("/api/search", "POST", {}).catch(() => {});
      const { results } = await client.call<{ results: Array<{ href: string; date: number }> }>(`/api/search?q=${path(input.query)}`);
      return results.map(({ href, date, ...result }) => ({ ...result, url: `${client.baseUrl}${href}`, date: new Date(date).toISOString() }));
    } },
  { name: "file_list", description: "List files with their ids, for attaching to events or sharing.", fields: { cursor: { type: "string", description: "next page, from the previous result" } },
    run: (client, input) => client.call(`/api/files${input.cursor ? `?cursor=${path(input.cursor)}` : ""}`) },
  { name: "file_visibility", description: "Make a file public or private.", fields: { id, visibility: { type: "string", description: "public or private", required: true } },
    run: (client, input) => client.call(`/api/files/${path(input.id)}`, "PATCH", { visibility: input.visibility }) },
];

export function runOperation(client: Client, name: string, input: Input) {
  const operation = OPERATIONS.find((item) => item.name === name);
  if (!operation) throw invalid(`Unknown operation: ${name}`);
  for (const [key, field] of Object.entries(operation.fields)) {
    if (field.required && (input[key] === undefined || input[key] === "")) throw invalid(`--${key} is required.`);
  }
  return operation.run(client, input);
}
