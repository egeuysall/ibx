"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { FilesShell } from "@/components/files/files-shell";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays, dateKey, startOfDay, startOfWeek, type CalendarEvent, type CalendarInfo, type EventInput } from "@/lib/calendar";
import { CalendarDialog, CalendarList } from "./calendar-list";
import { ShareDialog, type Share } from "./share-dialog";
import { request } from "./request";
import { EventDialog, type Draft, type FileOption } from "./event-dialog";
import { buildItems, HOUR_MS, type CalendarTodo, type Item } from "./items";
import { TimeGrid } from "./time-grid";

/** Every page, so a search in the picker can find any file. */
async function loadFiles() {
  type Listed = Omit<FileOption, "folderPath"> & { folderId?: string };
  const found: FileOption[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const data: { files: Listed[]; folders: Array<{ id: string; path: string[] }>; cursor: string | null } =
      await request(`/api/files${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    found.push(...data.files.map((file) => ({ ...file, folderPath: data.folders.find((folder) => folder.id === file.folderId)?.path.join("/") ?? "" })));
    cursor = data.cursor;
    if (!cursor) break;
  }
  return found;
}

const HIDDEN_KEY = "ibx:calendar:hidden";

const saveBlock = (todoId: string, start: number, hours: number) => request(`/api/todos/${encodeURIComponent(todoId)}`, "PATCH",
  { timeBlockStart: start, estimatedHours: hours, dueDate: dateKey(start) });

export function CalendarView() {
  const [view, setView] = useState<"week" | "day">("week");
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [todos, setTodos] = useState<CalendarTodo[]>([]);
  const [files, setFiles] = useState<FileOption[]>([]);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [editing, setEditing] = useState<CalendarInfo | "new" | null>(null);
  const [share, setShare] = useState<Share | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);

  const days = useMemo(() => view === "day" ? [anchor] : Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor), index)), [view, anchor]);
  const from = days[0];
  const to = addDays(days[days.length - 1], 1);

  const load = useCallback(async () => {
    try {
      const [calendarData, eventData, todoData] = await Promise.all([
        request<{ calendars: CalendarInfo[] }>("/api/calendars"),
        request<{ events: CalendarEvent[] }>(`/api/events?before=${to}`),
        request<{ todos: CalendarTodo[] }>("/api/todos"),
      ]);
      setCalendars(calendarData.calendars);
      setEvents(eventData.events);
      setTodos(todoData.todos);
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load the calendar."); }
  }, [to]);

  // Dates come from the browser's timezone, so nothing renders until it is here.
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setView("day");
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
      if (Array.isArray(saved)) setHidden(saved.filter((id) => typeof id === "string"));
    } catch { /* Storage may be unavailable. */ }
    // A search result links to the week an event is in.
    const date = Number(new URLSearchParams(window.location.search).get("date"));
    if (date > 0) setAnchor(startOfDay(date));
    setMounted(true);
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  const step = useCallback((direction: number) => setAnchor((current) => addDays(current, direction * (view === "day" ? 1 : 7))), [view]);
  const open = (next: Draft) => {
    setDraft(next);
    void loadFiles().then(setFiles).catch(() => toast.error("Could not load files to reference."));
  };
  const create = (start: number, end: number, allDay: boolean) => open({
    id: null, kind: null, title: "", notes: null, start, end, allDay, calendarId: calendars.find((calendar) => !hidden.includes(calendar.id))?.id ?? "", recurrence: "none", fileIds: [], todoIds: [],
  });
  const newNow = () => {
    const base = Date.now() >= from && Date.now() < to ? new Date().setMinutes(0, 0, 0) + HOUR_MS : new Date(from).setHours(9);
    create(base, base + HOUR_MS, false);
  };
  const openItem = (item: Item) => {
    if (item.series.kind === "event") return open({ ...item.series.event, kind: "event" });
    const { todo } = item.series;
    // A repeating block is edited at its series start, not at the occurrence that was clicked.
    const start = todo.timeBlockStart!;
    open({ id: todo.id, kind: "todo", title: todo.title, notes: todo.notes, start, end: start + (item.end - item.start), allDay: false, calendarId: "", recurrence: todo.recurrence, fileIds: [], todoIds: [] });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (draft || editing || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable], [role=grid]")) return;
      if (event.key === "t") setAnchor(startOfDay(Date.now()));
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
      if (event.key === "d") setView("day");
      if (event.key === "w") setView("week");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draft, editing, step]);

  const stopSharing = (action: () => Promise<unknown>) => () => void action().then(() => { setShare(null); return load(); })
    .catch((reason: Error) => toast.error(reason.message));
  async function shareEvent(id: string, title: string) {
    try {
      const { url } = await request<{ url: string }>(`/api/events/${id}/share`, "POST");
      setDraft(null);
      setShare({ title: `share ${title}`, url, note: "shows the title, time and meeting link. notes, files and todos stay private.", stop: stopSharing(() => request(`/api/events/${id}/share`, "DELETE")) });
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not share."); }
  }
  async function shareCalendar(calendar: CalendarInfo) {
    try {
      await request(`/api/calendars/${calendar.id}`, "PATCH", { shared: true });
      const { calendars: next } = await request<{ calendars: CalendarInfo[] }>("/api/calendars");
      setCalendars(next);
      const url = next.find((item) => item.id === calendar.id)?.url;
      if (url) setShare({ title: `share ${calendar.name}`, url, note: "shows titles and times only. add /feed to the link to subscribe from another calendar app.",
        stop: stopSharing(() => request(`/api/calendars/${calendar.id}`, "PATCH", { shared: false })) });
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not share."); }
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      setDraft(null);
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not save."); }
    finally { await load(); setBusy(false); }
  }

  /** A drag moves the whole series by the same amount as the occurrence that was dragged. */
  function change(item: Item, start: number, end: number) {
    const shift = start - item.start;
    if (item.series.kind === "event") {
      const { id, ...input } = item.series.event;
      const next = { ...input, start: input.start + shift, end: input.start + shift + (end - start) };
      setEvents((current) => current.map((event) => event.id === id ? { id, ...next } : event));
      void run(() => request(`/api/events/${id}`, "PUT", next));
    } else {
      const { todo } = item.series;
      const next = todo.timeBlockStart! + shift;
      const hours = Math.max(0.25, Math.min(24, Math.round((end - start) / HOUR_MS * 4) / 4));
      setTodos((current) => current.map((row) => row.id === todo.id ? { ...row, timeBlockStart: next, estimatedHours: hours } : row));
      void run(() => saveBlock(todo.id, next, hours));
    }
  }

  const items = useMemo(() => buildItems(events.filter((event) => !hidden.includes(event.calendarId)), hidden.includes("todos") ? [] : todos, calendars, from, to), [events, todos, calendars, hidden, from, to]);
  const show = (id: string, visible: boolean) => {
    const next = visible ? hidden.filter((item) => item !== id) : [...hidden, id];
    setHidden(next);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
  };
  const list = <CalendarList calendars={calendars} hidden={hidden} onShow={show} onEdit={setEditing} onShare={(calendar) => void shareCalendar(calendar)} />;
  const month = new Date(anchor).toLocaleDateString("en-US", { month: "long", year: "numeric" }).toLowerCase();
  const picker = (close?: () => void) => <Calendar mode="single" selected={new Date(anchor)} month={new Date(anchor)}
    onMonthChange={(date) => setAnchor(startOfDay(date.getTime()))}
    onSelect={(date) => { if (date) { setAnchor(startOfDay(date.getTime())); close?.(); } }} />;

  return (
    <FilesShell username={null} terminalStorageKey="ibx:terminal:v1:calendar" title="calendar" active="/calendar">
      {mounted && <div className="-mx-4 -my-4 flex h-[calc(100dvh-3rem)] min-w-0 flex-col md:-mx-6">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 md:px-6">
          <Popover><PopoverTrigger render={<Button variant="ghost" size="sm" className="-ml-3 text-sm xl:pointer-events-none" />}>{month}</PopoverTrigger>
            <PopoverContent className="w-auto p-0">{picker()}</PopoverContent></Popover>
          <Popover><PopoverTrigger render={<Button variant="ghost" size="sm" className="xl:hidden" />}>calendars</PopoverTrigger>
            <PopoverContent className="w-60 p-2">{list}</PopoverContent></Popover>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>{"<"}</Button>
            <Button variant="outline" size="sm" onClick={() => setAnchor(startOfDay(Date.now()))}>today</Button>
            <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => step(1)}>{">"}</Button>
            <ToggleGroup value={[view]} onValueChange={(value) => { if (value[0]) setView(value[0] as "week" | "day"); }} variant="outline" size="sm" spacing={0} aria-label="View">
              <ToggleGroupItem value="day">day</ToggleGroupItem><ToggleGroupItem value="week">week</ToggleGroupItem>
            </ToggleGroup>
            <Button size="sm" onClick={newNow}>new</Button>
          </div>
        </div>
        {error && <div role="alert" className="flex items-center gap-3 px-4 pb-2 text-xs text-destructive md:px-6">{error}<Button variant="outline" size="sm" onClick={() => void load()}>retry</Button></div>}
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-60 shrink-0 flex-col gap-3 border-t border-r border-border p-2 xl:flex">
            {picker()}
            <div className="border-t border-border px-2 pt-3">{list}</div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <TimeGrid days={days} items={items} now={now} onOpen={openItem} onCreate={create} onChange={change} />
          </div>
        </div>
      </div>}
      {editing && <CalendarDialog key={editing === "new" ? "new" : editing.id} calendar={editing === "new" ? null : calendars.find((item) => item.id === editing.id) ?? editing}
        canDelete={calendars.length > 1} onClose={() => setEditing(null)} onChanged={load} />}
      <Toaster position="bottom-right" />
      {share && <ShareDialog share={share} onClose={() => setShare(null)} />}
      {draft && <EventDialog key={`${draft.id ?? "new"}:${draft.start}`} draft={draft} calendars={calendars} todos={todos} files={files} busy={busy} onClose={() => setDraft(null)}
        onShare={draft.id && draft.kind === "event" ? () => void shareEvent(draft.id!, draft.title) : undefined}
        onSaveEvent={(input: EventInput) => void run(() => draft.id ? request(`/api/events/${draft.id}`, "PUT", input) : request("/api/events", "POST", input))}
        onSaveBlock={(todoId, start, hours) => void run(() => saveBlock(todoId, start, hours))}
        onRemove={() => void run(() => draft.kind === "todo"
          ? request(`/api/todos/${encodeURIComponent(draft.id!)}`, "PATCH", { timeBlockStart: null })
          : request(`/api/events/${draft.id}`, "DELETE"))} />}
    </FilesShell>
  );
}
