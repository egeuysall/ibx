"use client";

import { useEffect, useState } from "react";

/** Formatted in the visitor's own timezone, which only the browser knows. */
export function SharedEvent({ start, end, allDay, recurrence }: { start: number; end: number; allDay: boolean; recurrence: string }) {
  const [when, setWhen] = useState("");
  useEffect(() => {
    const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
    setWhen(allDay ? day.formatRange(start, end - 1) : `${day.format(start)}, ${time.formatRange(start, end)}`);
  }, [start, end, allDay]);
  return <p className="min-h-4 text-xs text-muted-foreground">{when.toLowerCase()}{recurrence !== "none" && when ? ` · repeats ${recurrence}` : ""}</p>;
}
