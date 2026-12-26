"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { SelectBox } from "@/components/calendar/pickers";
import { request } from "@/components/calendar/request";
import { PublicProfileAvatar } from "@/components/public-profile-avatar";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/sonner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTheme } from "@/hooks/useTheme";
import { MEETING_MS } from "@/lib/meet";
import { cn } from "@/lib/utils";

// Every control wears the same edge and fill as a free day, so it reads as something to press.
const control = "border! border-foreground/20! bg-foreground/10!";
const field = `h-8 ${control} px-2`;
const toggle = `${control} aria-pressed:bg-primary! aria-pressed:text-primary-foreground!`;

/** The calendar day a moment falls on in a timezone, as a local date the picker can compare. */
function dayIn(zone: string, value: number) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** The first of a month is named, and today has a dot. */
function DayCell(props: React.ComponentProps<typeof CalendarDayButton>) {
  const { date } = props.day;
  return <CalendarDayButton {...props}>
    {date.getDate() === 1 && <span aria-hidden className="absolute top-1 text-[9px]!">{date.toLocaleDateString("en-US", { month: "short" }).toLowerCase()}</span>}
    {props.children}
    {props.modifiers.today && <span aria-hidden className="absolute bottom-1.5 size-1 rounded-full bg-current" />}
  </CalendarDayButton>;
}

export function BookMeeting({ username }: { username: string }) {
  useTheme();
  const [slots, setSlots] = useState<number[] | null>(null);
  const [error, setError] = useState("");
  const [zone, setZone] = useState("");
  const [hours, setHours] = useState<"12" | "24">("12");
  const [picked, setPicked] = useState("");
  const [shown, setShown] = useState<Date | null>(null);
  const [start, setStart] = useState(0);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");

  useEffect(() => {
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    void request<{ slots: number[] }>(`/api/public/meet/${username}`).then(({ slots }) => setSlots(slots)).catch((reason: Error) => setError(reason.message));
  }, [username]);

  const zones = useMemo(() => zone ? [...new Set([zone, ...Intl.supportedValuesOf("timeZone")])].map((id) => ({ id, label: id.replaceAll("_", " ") })) : [], [zone]);
  const days = useMemo(() => new Set(zone ? (slots ?? []).map((slot) => dayIn(zone, slot).getTime()) : []), [slots, zone]);
  const day = days.has(Number(picked)) ? Number(picked) : [...days][0];
  const time = (value: number) => new Date(value).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hourCycle: hours === "24" ? "h23" : "h12" }).toLowerCase().replace(" ", "");
  const date = (value: number) => new Date(value).toLocaleDateString("en-US", { timeZone: zone, weekday: "long", month: "long", day: "numeric" }).toLowerCase();

  async function book() {
    setBusy(true);
    try {
      setUrl((await request<{ url: string }>(`/api/public/meet/${username}`, "POST", { name, topic, start })).url);
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not book."); }
    finally { setBusy(false); }
  }

  return <main className="flex min-h-dvh items-start justify-center p-4 md:items-center">
    <div className="grid w-full max-w-4xl overflow-hidden rounded-md border border-border md:grid-cols-[16rem_minmax(0,1fr)_14rem]">
      <section className="flex flex-col gap-3 border-b border-border p-5 md:border-r md:border-b-0">
        <div className="self-start"><PublicProfileAvatar name={username} /></div>
        <div>
          <p className="text-xs text-muted-foreground">@{username}</p>
          <h1 className="text-base">meeting</h1>
        </div>
        <p className="text-xs text-muted-foreground">{MEETING_MS / 60_000} min · ibx video call</p>
        {zone && <SelectBox label="Timezone" options={zones} value={zone} className="[&_[data-slot=input-group]]:border-foreground/20! [&_[data-slot=input-group]]:bg-foreground/10!" onChange={(id) => { setZone(id); setPicked(""); setShown(null); setStart(0); }} />}
      </section>

      <section aria-label="Date" className="flex justify-center border-b border-border p-3 md:border-r md:border-b-0 md:p-5">
        {slots && zone ? <Calendar mode="single" fixedWeeks className="w-full max-w-sm p-0 [--cell-size:--spacing(10)]" components={{ DayButton: DayCell }}
          selected={day ? new Date(day) : undefined} month={shown ?? (day ? new Date(day) : new Date())} onMonthChange={setShown}
          startMonth={new Date()} endMonth={new Date(Math.max(Date.now(), ...days))}
          disabled={(value) => !days.has(value.getTime())}
          modifiers={{
            free: (value: Date) => days.has(value.getTime()),
            // Days spilling over from last month are left blank; next month's stay, so they can be picked.
            earlier: (value: Date) => { const month = shown ?? new Date(day || Date.now()); return value < new Date(month.getFullYear(), month.getMonth(), 1); },
          }}
          modifiersClassNames={{ free: "[&>button:not([data-selected-single=true])]:bg-foreground/15", earlier: "invisible" }}
          classNames={{
            root: "w-full",
            month_caption: "flex h-(--cell-size) w-full items-center justify-start px-1",
            nav: "absolute inset-x-0 top-0 flex w-full items-center justify-end gap-1",
            caption_label: "text-sm font-medium select-none",
            // The same gap between rows as between columns, all of it from the day padding.
            week: "flex w-full",
                        day: "group/day relative aspect-square h-full w-full p-0.5 text-center select-none",
            today: "",
            outside: "",
            disabled: "text-muted-foreground",
          }}
          onSelect={(value) => { if (value) { setPicked(String(value.getTime())); setStart(0); } }} />
          : <p role="status" className="self-center text-xs text-muted-foreground">{error || "loading times..."}</p>}
      </section>

      <section aria-label="Time" className="flex min-h-48 flex-col gap-3 p-5 md:h-[28rem]">
        {url ? <>
          <p className="text-xs">booked for {date(start)} at {time(start)}. save this link, it is how you join.</p>
          <Input readOnly aria-label="Meeting link" value={url} onFocus={(event) => event.target.select()} className={cn(field, "text-xs normal-case!")} />
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Could not copy."))}>copy link</Button>
        </> : start ? <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void book(); }}>
          <p className="text-xs">{date(start)}, {time(start)}</p>
          <Input autoFocus aria-label="Your name" placeholder="your name" required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} className={field} />
          <Input aria-label="What is it about" placeholder="topic (optional)" maxLength={500} value={topic} onChange={(event) => setTopic(event.target.value)} className={field} />
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>{busy ? "booking..." : "book"}</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setStart(0)}>back</Button>
        </form> : slots && day ? <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm">{new Date(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).toLowerCase()}</h2>
            <ToggleGroup value={[hours]} onValueChange={(value) => { if (value[0]) setHours(value[0] as "12" | "24"); }} variant="outline" size="sm">
              <ToggleGroupItem value="12" className={toggle}>12h</ToggleGroupItem><ToggleGroupItem value="24" className={toggle}>24h</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div role="group" aria-label="Free times" className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            {slots.filter((slot) => dayIn(zone, slot).getTime() === day).map((slot) => <Button key={slot} type="button" variant="outline" className={cn("shrink-0 hover:bg-foreground/20!", control)} onClick={() => setStart(slot)}>{time(slot)}</Button>)}
          </div>
        </> : slots && <p className="text-xs text-muted-foreground">no free times right now.</p>}
      </section>
    </div>
    <Toaster position="bottom-right" />
  </main>;
}
