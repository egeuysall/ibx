"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { addDays, layoutDay, startOfDay } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { COLOR_CLASSES, overlapsDay, timeLabel, type Item } from "./items";

const HOUR_PX = 48;
const SNAP = 15;
const DAY_MINUTES = 24 * 60;

type Drag = { mode: "create" | "move" | "resize"; item?: Item; day: number; from: number; to: number; moved: boolean };

const minutesOf = (time: number, day: number) => Math.max(0, Math.min(DAY_MINUTES, (time - day) / 60_000));
/** The clock time on that day, so a day with a clock change still lands on the hour shown. */
const atMinutes = (day: number, minutes: number) => new Date(day).setHours(0, minutes, 0, 0);

export function TimeGrid({ days, items, now, readOnly = false, onOpen, onCreate, onChange }: {
  days: number[]; items: Item[]; now: number; readOnly?: boolean;
  onOpen: (item: Item) => void;
  onCreate: (start: number, end: number, allDay: boolean) => void;
  onChange: (item: Item, start: number, end: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const touch = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const columns = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` };
  const today = startOfDay(now);

  useEffect(() => { scroller.current?.scrollTo({ top: Math.max(0, new Date().getHours() - 2) * HOUR_PX }); }, []);

  function point(event: { clientX: number; clientY: number }) {
    const rect = body.current!.getBoundingClientRect();
    const width = (rect.width - 56) / days.length;
    return {
      day: days[Math.max(0, Math.min(days.length - 1, Math.floor((event.clientX - rect.left - 56) / width)))],
      minutes: Math.max(0, Math.min(DAY_MINUTES, Math.round((event.clientY - rect.top) / HOUR_PX * 60 / SNAP) * SNAP)),
    };
  }

  // Mouse and pen only: a finger on the grid has to stay free to scroll, so touch just taps.
  function begin(event: ReactPointerEvent, mode: Drag["mode"], item?: Item) {
    touch.current = event.pointerType === "touch";
    dragged.current = false;
    if (readOnly || touch.current || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = point(event);
    const origin = { x: event.clientX, y: event.clientY };
    const length = item ? (item.end - item.start) / 60_000 : 60;
    const itemStart = item ? (item.start - startOfDay(item.start)) / 60_000 : start.minutes;
    let current: Drag = { mode, item, day: mode === "resize" ? startOfDay(item!.start) : start.day,
      from: itemStart, to: itemStart + (item ? length : 60), moved: false };
    const move = (next: PointerEvent) => {
      if (!current.moved && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) < 4) return;
      const at = point(next);
      if (mode === "move") {
        const from = Math.max(0, Math.min(DAY_MINUTES - SNAP, itemStart + at.minutes - start.minutes));
        current = { ...current, day: at.day, from, to: from + length, moved: true };
      } else if (mode === "resize") {
        current = { ...current, to: Math.max(itemStart + SNAP, at.minutes), moved: true };
      } else {
        current = { ...current, from: Math.min(start.minutes, at.minutes), to: Math.max(start.minutes + SNAP, at.minutes), moved: true };
      }
      setDrag(current);
    };
    const finish = (apply: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setDrag(null);
      dragged.current = current.moved;
      if (!apply) return;
      const from = atMinutes(current.day, current.from);
      const to = atMinutes(current.day, current.to);
      if (mode === "create") onCreate(from, to, false);
      else if (current.moved) onChange(item!, mode === "resize" ? item!.start : from, to);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto border-t border-border select-none">
      <div className="sticky top-0 z-10 bg-background">
        <div className="grid border-b border-border" style={columns}>
          <span />
          {days.map((day) => <div key={day} className={cn("border-l border-border py-2 text-center text-xs", day === today ? "text-foreground" : "text-muted-foreground")}>
            {new Date(day).toLocaleDateString("en-US", { weekday: "short" }).toLowerCase()}{" "}
            <span className={cn("tabular-nums", day === today && "rounded-sm bg-foreground px-1 py-0.5 text-background")}>{new Date(day).getDate()}</span>
          </div>)}
        </div>
        <div className="grid border-b border-border" style={columns}>
          <span className="pr-2 pt-1 text-right text-[10px] text-muted-foreground">all-day</span>
          {days.map((day) => <div key={day} className="flex min-h-7 min-w-0 flex-col gap-0.5 border-l border-border p-0.5"
            onClick={(event) => { if (!readOnly && event.target === event.currentTarget) onCreate(day, addDays(day, 1), true); }}>
            {items.filter((item) => item.allDay && overlapsDay(item, day)).map((item) => <Button key={item.key} type="button" variant="ghost" size="xs" onClick={() => onOpen(item)}
              className={cn("h-5 w-full justify-start rounded-sm border-0 border-l-4 px-1 font-normal", COLOR_CLASSES[item.color])}><span className="truncate">{item.title}</span></Button>)}
          </div>)}
        </div>
      </div>
      <div ref={body} className="relative grid" style={{ ...columns, height: 24 * HOUR_PX }}>
        <div className="relative">
          {Array.from({ length: 23 }, (_, index) => <span key={index} className="absolute right-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted-foreground tabular-nums" style={{ top: (index + 1) * HOUR_PX }}>
            {((index + 1) % 12) || 12} {index + 1 < 12 ? "am" : "pm"}
          </span>)}
        </div>
        {days.map((day) => {
          const end = addDays(day, 1);
          const blocks = layoutDay(items.filter((item) => !item.allDay && overlapsDay(item, day)));
          return <div key={day} role="group" aria-label={new Date(day).toDateString()} className="relative min-w-0 border-l border-border"
            style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_PX - 1}px, color-mix(in oklab, var(--border) 60%, transparent) ${HOUR_PX - 1}px ${HOUR_PX}px)` }}
            onPointerDown={(event) => { if (event.target === event.currentTarget) begin(event, "create"); }}
            onClick={(event) => {
              if (readOnly || !touch.current || event.target !== event.currentTarget) return;
              const minutes = Math.floor(point(event).minutes / 30) * 30;
              onCreate(atMinutes(day, minutes), atMinutes(day, minutes + 60), false);
            }}>
            {blocks.map((item) => {
              const top = minutesOf(item.start, day) / 60 * HOUR_PX;
              const height = Math.max(18, (minutesOf(Math.min(item.end, end), day) - minutesOf(item.start, day)) / 60 * HOUR_PX - 2);
              return <Button key={item.key} type="button" variant="ghost" aria-label={`${item.title}, ${timeLabel(item.start)} to ${timeLabel(item.end)}`}
                onPointerDown={(event) => begin(event, "move", item)}
                onClick={() => { if (!dragged.current) onOpen(item); dragged.current = false; }}
                className={cn("absolute flex flex-col items-start justify-start gap-0 overflow-hidden rounded-sm border-0 border-l-4 px-1 py-0 text-left text-xs leading-4 font-normal active:not-aria-[haspopup]:translate-y-0", COLOR_CLASSES[item.color],
                  item.series.kind === "todo" && "border-dashed", (item.end < now || item.done) && "[&>span]:opacity-70", drag?.item?.key === item.key && drag.moved && "opacity-30")}
                style={{ top, height, left: `calc(${item.column / item.columns * 100}% + 1px)`, width: `calc(${100 / item.columns}% - 3px)` }}>
                <span className={cn("w-full truncate", item.done && "line-through")}>{item.title}</span>
                {height >= 34 && <span className="w-full truncate text-[10px] text-muted-foreground">{timeLabel(item.start)} - {timeLabel(item.end)}</span>}
                {!readOnly && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" onPointerDown={(event) => begin(event, "resize", item)} />}
              </Button>;
            })}
            {drag?.moved && drag.day === day && <div aria-hidden className="pointer-events-none absolute inset-x-px rounded-sm border border-foreground/60 bg-foreground/10 px-1 text-[10px]"
              style={{ top: drag.from / 60 * HOUR_PX, height: (Math.min(drag.to, DAY_MINUTES) - drag.from) / 60 * HOUR_PX }}>
              {timeLabel(atMinutes(day, drag.from))} - {timeLabel(atMinutes(day, drag.to))}
            </div>}
            {day === today && <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-foreground/60" style={{ top: minutesOf(now, day) / 60 * HOUR_PX }} />}
          </div>;
        })}
      </div>
    </div>
  );
}
