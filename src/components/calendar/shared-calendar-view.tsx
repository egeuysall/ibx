"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/hooks/useTheme";
import { addDays, startOfDay, startOfWeek, type CalendarEvent, type EventColor } from "@/lib/calendar";
import { buildItems } from "./items";
import { TimeGrid } from "./time-grid";

type Shared = { name: string; color: EventColor; events: Array<Pick<CalendarEvent, "id" | "title" | "start" | "end" | "allDay" | "recurrence">> };
const ignore = () => {};

export function SharedCalendarView({ calendar }: { calendar: Shared }) {
  useTheme();
  const [anchor, setAnchor] = useState<number | null>(null);
  const [narrow, setNarrow] = useState(false);

  // Times are shown in the visitor's timezone, so the grid waits for the browser.
  useEffect(() => {
    setNarrow(window.matchMedia("(max-width: 767px)").matches);
    setAnchor(startOfDay(Date.now()));
  }, []);
  if (anchor === null) return null;

  const days = narrow ? [anchor] : Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor), index));
  const events = calendar.events.map((event) => ({ ...event, calendarId: "shared", notes: null, fileIds: [], todoIds: [] }));
  const items = buildItems(events, [], [{ id: "shared", name: calendar.name, color: calendar.color, shareToken: null }], days[0], addDays(days[days.length - 1], 1));

  return <main className="flex h-dvh min-w-0 flex-col">
    <header className="flex flex-wrap items-center gap-2 px-4 py-2 md:px-6">
      <h1 className="min-w-0 truncate text-sm">{calendar.name}</h1>
      <span className="text-xs text-muted-foreground">{new Date(anchor).toLocaleDateString("en-US", { month: "long", year: "numeric" }).toLowerCase()}</span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => setAnchor(addDays(anchor, narrow ? -1 : -7))}>{"<"}</Button>
        <Button variant="outline" size="sm" onClick={() => setAnchor(startOfDay(Date.now()))}>today</Button>
        <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => setAnchor(addDays(anchor, narrow ? 1 : 7))}>{">"}</Button>
      </div>
    </header>
    <TimeGrid readOnly days={days} items={items} now={Date.now()} onOpen={ignore} onCreate={ignore} onChange={ignore} />
  </main>;
}
