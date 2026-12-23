"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays, dateKey, startOfDay, type CalendarInfo, type EventInput } from "@/lib/calendar";
import { MEETING_MS, MEETINGS_PER_DAY } from "@/lib/meet";
import { cn } from "@/lib/utils";
import { COLOR_DOTS, HOUR_MS, type CalendarTodo } from "./items";
import { DateBox, ReferenceBox, SelectBox, TimeBox } from "./pickers";

export type FileOption = { id: string; fileName: string; url: string; createdAt: number; folderPath: string };

const REPEAT_OPTIONS = [{ id: "none", label: "does not repeat" }, { id: "daily", label: "daily" }, { id: "weekly", label: "weekly" }, { id: "monthly", label: "monthly" }];
const shortDate = (time: number, timeZone?: string) => new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone }).toLowerCase();

/** `kind` null is a new entry, which can still become either an event or a todo block. */
export type Draft = EventInput & { id: string | null; kind: "event" | "todo" | null; meetingCode?: string };
type Kind = "event" | "todo" | "meeting";

const clock = (time: number) => new Date(time).toTimeString().slice(0, 5);
const toTime = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime();
const fieldClass = "h-8 border border-border bg-background px-2";

export function EventDialog({ draft, calendars, todos, files, busy, onClose, onShare, onSaveEvent, onSaveBlock, onRemove }: {
  draft: Draft; calendars: CalendarInfo[]; todos: CalendarTodo[]; files: FileOption[]; busy: boolean;
  onClose: () => void;
  onSaveEvent: (input: EventInput & { meet?: boolean }) => void;
  onShare?: () => void;
  onSaveBlock: (todoId: string, start: number, hours: number) => void;
  onRemove: () => void;
}) {
  const [type, setType] = useState<Kind>(draft.meetingCode ? "meeting" : draft.kind ?? "event");
  const meeting = type === "meeting";
  const [title, setTitle] = useState(draft.title);
  const [notes, setNotes] = useState(draft.notes ?? "");
  const [allDay, setAllDay] = useState(draft.allDay);
  const [date, setDate] = useState(dateKey(draft.start));
  const [lastDate, setLastDate] = useState(dateKey(draft.allDay ? addDays(draft.end, -1) : draft.end));
  const [startTime, setStartTime] = useState(draft.allDay ? "09:00" : clock(draft.start));
  const [endTime, setEndTime] = useState(draft.allDay ? "10:00" : clock(draft.end));
  const [calendarId, setCalendarId] = useState(draft.calendarId || calendars[0]?.id || "");
  const [recurrence, setRecurrence] = useState(draft.recurrence);
  const [fileIds, setFileIds] = useState(draft.fileIds);
  const [todoIds, setTodoIds] = useState(draft.todoIds);
  const [blockId, setBlockId] = useState(draft.kind === "todo" ? draft.id : null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const block = todos.find((todo) => todo.id === blockId);
  // Open todos first, soonest due first.
  const todoOptions = [...todos].sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (a.dueDate ?? Infinity) - (b.dueDate ?? Infinity))
    .map((todo) => ({ id: todo.id, label: todo.title, open: todo.status === "open", hint: [todo.status === "done" ? "done" : "", todo.dueDate ? `due ${shortDate(todo.dueDate, "UTC")}` : ""].filter(Boolean).join(" · ") }));
  const fileOptions = [...files].sort((a, b) => b.createdAt - a.createdAt)
    .map((file) => ({ id: file.id, label: file.fileName, hint: `${file.folderPath ? `${file.folderPath} · ` : ""}${shortDate(file.createdAt)}` }));

  function save() {
    const start = allDay && type === "event" ? startOfDay(toTime(date, "00:00")) : toTime(date, startTime);
    let end = meeting ? start + MEETING_MS : allDay && type === "event" ? addDays(toTime(lastDate, "00:00"), 1) : toTime(date, endTime);
    // An end at or before the start means it runs past midnight.
    if (!allDay && end <= start) end = addDays(end, 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return setError("Check the date and time.");
    if (type === "todo") {
      if (!blockId) return setError("Pick a todo.");
      return onSaveBlock(blockId, start, Math.max(0.25, Math.min(24, Math.round((end - start) / HOUR_MS * 4) / 4)));
    }
    if (!title.trim()) return setError("Add a title.");
    if (!calendarId) return setError("Pick a calendar.");
    onSaveEvent({ title, notes: notes || null, start, end, allDay: !meeting && allDay, calendarId, recurrence: meeting ? "none" : recurrence, fileIds, todoIds, ...(meeting && !draft.id ? { meet: true } : {}) });
  }

  const chip = (key: string, label: string, href: string, remove: () => void) => <li key={key} className="flex min-w-0 items-center gap-2 text-xs">
    <a href={href} target="_blank" rel="noreferrer" className="min-w-0 truncate underline underline-offset-2">{label}</a>
    <Button type="button" variant="ghost" size="xs" className="ml-auto" aria-label={`Remove ${label}`} onClick={remove}>remove</Button>
  </li>;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>{draft.kind === "todo" ? "todo block" : draft.meetingCode ? "meeting" : draft.kind ? "edit event" : "new"}</DialogTitle></DialogHeader>
        <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); save(); }}>
          {!draft.kind && <ToggleGroup value={[type]} onValueChange={(value) => { if (value[0]) { setType(value[0] as Kind); setAllDay(false); setError(""); } }} variant="outline" size="sm" spacing={0} aria-label="Type">
            <ToggleGroupItem value="event">event</ToggleGroupItem><ToggleGroupItem value="todo">todo block</ToggleGroupItem><ToggleGroupItem value="meeting">meeting</ToggleGroupItem>
          </ToggleGroup>}
          {type !== "todo"
            ? <Input autoFocus aria-label="Title" placeholder="title" value={title} maxLength={140} onChange={(event) => setTitle(event.target.value)} className={fieldClass} />
            : block ? <p className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{block.title}</span>
                <Link href={`/app/todos/task--${encodeURIComponent(block.id)}`} className="shrink-0 text-xs underline underline-offset-2">open task</Link></p>
              : <SelectBox label="search todos" options={todoOptions.filter((option) => option.open)} value={blockId} onChange={setBlockId} />}
          <DateBox label="Date" value={date} onChange={(next) => { setDate(next); if (lastDate < next) setLastDate(next); }} />
          <div className="flex flex-wrap items-center gap-2">
            {allDay && type === "event"
              ? <><span className="text-muted-foreground">to</span><DateBox label="Last day" value={lastDate} onChange={(next) => { setLastDate(next); if (next < date) setDate(next); }} /></>
              : <><TimeBox label="Start time" value={startTime} onChange={setStartTime} />
                {meeting ? <span className="text-xs text-muted-foreground">{MEETING_MS / 60_000} minutes</span>
                  : <><span className="text-muted-foreground">to</span><TimeBox label="End time" value={endTime} onChange={setEndTime} /></>}</>}
          </div>
          {type !== "todo" && <>
            {draft.meetingCode && <Button type="button" variant="outline" size="sm" nativeButton={false} render={<Link href={`/m/${draft.meetingCode}`} />}>open meeting</Button>}
            {meeting && !draft.id && <p className="text-xs text-muted-foreground">video, screen share and chat. {MEETINGS_PER_DAY} meetings a day.</p>}
            {!meeting && <Label className="gap-2 text-xs font-normal"><Checkbox checked={allDay} onCheckedChange={(checked) => setAllDay(checked === true)} />all day</Label>}
            <div className={meeting ? "grid gap-2" : "grid grid-cols-2 gap-2"}>
              {!meeting && <SelectBox label="Repeat" options={REPEAT_OPTIONS} value={recurrence} onChange={(id) => setRecurrence(id as EventInput["recurrence"])} />}
              <SelectBox label="Calendar" options={calendars.map((item) => ({ id: item.id, label: item.name, dot: COLOR_DOTS[item.color] }))} value={calendarId} onChange={setCalendarId} />
            </div>
            <Textarea aria-label="Notes" placeholder="notes" value={notes} maxLength={4000} onChange={(event) => setNotes(event.target.value)} className="min-h-16 border border-border" />
            <ReferenceBox label="search files to reference" options={fileOptions} values={fileIds} onChange={setFileIds} />
            <ReferenceBox label="search todos to reference" options={todoOptions} values={todoIds} onChange={setTodoIds} />
            {(fileIds.length > 0 || todoIds.length > 0) && <ul aria-label="References" className="flex min-w-0 flex-col gap-1">
              {fileIds.map((id) => { const file = files.find((item) => item.id === id); return chip(id, file?.fileName ?? "file", file?.url ?? `/api/attachments/${id}/file`, () => setFileIds(fileIds.filter((item) => item !== id))); })}
              {todoIds.map((id) => chip(id, todos.find((item) => item.id === id)?.title ?? "todo", `/app/todos/task--${encodeURIComponent(id)}`, () => setTodoIds(todoIds.filter((item) => item !== id))))}
            </ul>}
          </>}
          {recurrence !== "none" && draft.id && <p className="text-xs text-muted-foreground">repeats {recurrence}: changes apply to every occurrence.</p>}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex items-center gap-2 pt-1">
            {draft.id && <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => { if (confirming) onRemove(); else setConfirming(true); }}>
              {confirming ? "confirm" : draft.kind === "todo" ? "remove from calendar" : "delete"}
            </Button>}
            {onShare && <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={busy} onClick={onShare}>share</Button>}
            <Button type="button" variant="ghost" size="sm" className={onShare ? undefined : "ml-auto"} onClick={onClose}>cancel</Button>
            <Button type="submit" size="sm" disabled={busy}>{busy ? "saving..." : "save"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
