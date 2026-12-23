import { addDays, occurrences, startOfDay, type CalendarEvent, type CalendarInfo, type EventColor, type Recurrence } from "@/lib/calendar";

export type CalendarTodo = {
  id: string; title: string; notes: string | null; status: "open" | "done";
  timeBlockStart: number | null; estimatedHours: number | null; recurrence: Recurrence; dueDate: number | null;
};

/** One occurrence on screen. `series` is the stored item it came from, which edits and drags change. */
export type Item = {
  key: string; title: string; start: number; end: number; allDay: boolean; color: EventColor; done: boolean;
  series: { kind: "event"; event: CalendarEvent } | { kind: "todo"; todo: CalendarTodo };
};

export const COLOR_CLASSES: Record<EventColor, string> = {
  g1: "border-l-[color-mix(in_oklab,var(--foreground)_100%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_34%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_44%,var(--background))]",
  g2: "border-l-[color-mix(in_oklab,var(--foreground)_82%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_29%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_39%,var(--background))]",
  g3: "border-l-[color-mix(in_oklab,var(--foreground)_68%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_25%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_35%,var(--background))]",
  g4: "border-l-[color-mix(in_oklab,var(--foreground)_56%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_21%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_31%,var(--background))]",
  g5: "border-l-[color-mix(in_oklab,var(--foreground)_45%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_17%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_27%,var(--background))]",
  g6: "border-l-[color-mix(in_oklab,var(--foreground)_35%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_13%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_23%,var(--background))]",
  g7: "border-l-[color-mix(in_oklab,var(--foreground)_27%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_10%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_20%,var(--background))]",
  g8: "border-l-[color-mix(in_oklab,var(--foreground)_20%,var(--background))] bg-[color-mix(in_oklab,var(--foreground)_8%,var(--background))] hover:bg-[color-mix(in_oklab,var(--foreground)_18%,var(--background))]",
};

export const COLOR_DOTS: Record<EventColor, string> = {
  g1: "bg-[color-mix(in_oklab,var(--foreground)_100%,var(--background))]",
  g2: "bg-[color-mix(in_oklab,var(--foreground)_82%,var(--background))]",
  g3: "bg-[color-mix(in_oklab,var(--foreground)_68%,var(--background))]",
  g4: "bg-[color-mix(in_oklab,var(--foreground)_56%,var(--background))]",
  g5: "bg-[color-mix(in_oklab,var(--foreground)_45%,var(--background))]",
  g6: "bg-[color-mix(in_oklab,var(--foreground)_35%,var(--background))]",
  g7: "bg-[color-mix(in_oklab,var(--foreground)_27%,var(--background))]",
  g8: "bg-[color-mix(in_oklab,var(--foreground)_20%,var(--background))]",
};

export const CHECK_CLASSES: Record<EventColor, string> = {
  g1: "data-checked:border-[color-mix(in_oklab,var(--foreground)_100%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_100%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_100%,var(--background))] data-checked:text-background",
  g2: "data-checked:border-[color-mix(in_oklab,var(--foreground)_82%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_82%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_82%,var(--background))] data-checked:text-background",
  g3: "data-checked:border-[color-mix(in_oklab,var(--foreground)_68%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_68%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_68%,var(--background))] data-checked:text-background",
  g4: "data-checked:border-[color-mix(in_oklab,var(--foreground)_56%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_56%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_56%,var(--background))] data-checked:text-background",
  g5: "data-checked:border-[color-mix(in_oklab,var(--foreground)_45%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_45%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_45%,var(--background))] data-checked:text-foreground",
  g6: "data-checked:border-[color-mix(in_oklab,var(--foreground)_35%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_35%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_35%,var(--background))] data-checked:text-foreground",
  g7: "data-checked:border-[color-mix(in_oklab,var(--foreground)_27%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_27%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_27%,var(--background))] data-checked:text-foreground",
  g8: "data-checked:border-[color-mix(in_oklab,var(--foreground)_20%,var(--background))] data-checked:bg-[color-mix(in_oklab,var(--foreground)_20%,var(--background))] dark:data-checked:bg-[color-mix(in_oklab,var(--foreground)_20%,var(--background))] data-checked:text-foreground",
};

/** Todo blocks are told apart from events by their dashed edge. */
export const TODO_COLOR: EventColor = "g3";

export const HOUR_MS = 3_600_000;

export const todoBlock = (todo: CalendarTodo) => {
  const start = todo.timeBlockStart!;
  return { start, end: start + (todo.estimatedHours || 1) * HOUR_MS, recurrence: todo.recurrence };
};

export function buildItems(events: CalendarEvent[], todos: CalendarTodo[], calendars: CalendarInfo[], from: number, to: number): Item[] {
  const colors = new Map(calendars.map((calendar) => [calendar.id, calendar.color]));
  return [
    ...events.flatMap((event) => occurrences(event, from, to).map(({ start, end }): Item => ({
      key: `${event.id}:${start}`, title: event.title, start, end, allDay: event.allDay, color: colors.get(event.calendarId) ?? "g5", done: false,
      series: { kind: "event", event },
    }))),
    ...todos.filter((todo) => todo.timeBlockStart).flatMap((todo) => occurrences(todoBlock(todo), from, to).map(({ start, end }): Item => ({
      key: `${todo.id}:${start}`, title: todo.title, start, end, allDay: false, color: TODO_COLOR, done: todo.status === "done",
      series: { kind: "todo", todo },
    }))),
  ];
}

export const overlapsDay = (item: { start: number; end: number }, day: number) => item.start < addDays(startOfDay(day), 1) && item.end > day;

export const timeLabel = (time: number) => new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
