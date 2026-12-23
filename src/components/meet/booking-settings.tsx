"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SelectBox, TimeBox } from "@/components/calendar/pickers";
import { request } from "@/components/calendar/request";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { CalendarInfo } from "@/lib/calendar";
import type { BookingSettings } from "@/lib/meet";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const choices = (values: number[], label: (value: number) => string, current: number) =>
  [...new Set([...values, current])].sort((a, b) => a - b).map((value) => ({ id: String(value), label: label(value) }));

export function BookingSettingsDialog({ initial, onClose, onSaved }: { initial: BookingSettings; onClose: () => void; onSaved: (settings: BookingSettings) => void }) {
  const [settings, setSettings] = useState(initial);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void request<{ calendars: CalendarInfo[] }>("/api/calendars").then((data) => setCalendars(data.calendars)).catch(() => toast.error("Could not load calendars."));
  }, []);
  const set = <Key extends keyof BookingSettings>(key: Key, value: BookingSettings[Key]) => setSettings((current) => ({ ...current, [key]: value }));
  const setDay = (day: number, value: BookingSettings["week"][number]) => set("week", settings.week.map((old, index) => index === day ? value : old));
  const zones = [...new Set([settings.timezone, ...Intl.supportedValuesOf("timeZone")])].map((id) => ({ id, label: id.replaceAll("_", " ") }));

  async function save() {
    setBusy(true);
    try {
      await request("/api/meet", "PATCH", { settings });
      onSaved(settings);
      onClose();
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not save."); }
    finally { setBusy(false); }
  }

  const field = (label: string, control: React.ReactNode) => <div className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-2 text-xs"><span className="text-muted-foreground">{label}</span>{control}</div>;

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>booking settings</DialogTitle></DialogHeader>
      <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <ul aria-label="Available hours" className="flex flex-col gap-1">
          {DAYS.map((name, day) => {
            const window = settings.week[day];
            return <li key={name} className="grid min-h-8 grid-cols-[3.5rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
              <Label className="gap-2 text-xs font-normal"><Checkbox checked={!!window} onCheckedChange={(checked) => setDay(day, checked === true ? { from: 540, to: 1020 } : null)} />{name.slice(0, 3)}</Label>
              {window ? <>
                <TimeBox className="w-full" label={`${name} from`} value={clock(window.from)} onChange={(value) => setDay(day, { ...window, from: minutes(value) })} />
                <span className="text-xs text-muted-foreground">to</span>
                <TimeBox className="w-full" label={`${name} to`} value={clock(window.to)} onChange={(value) => setDay(day, { ...window, to: minutes(value) })} />
              </> : <span className="col-span-3 text-xs text-muted-foreground">unavailable</span>}
            </li>;
          })}
        </ul>
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          {field("timezone", <SelectBox label="Timezone" options={zones} value={settings.timezone} onChange={(id) => set("timezone", id)} />)}
          {field("gap between", <SelectBox label="Gap between meetings" options={choices([0, 15, 30, 60, 120], (value) => value ? `${value} minutes` : "none", settings.gap)} value={String(settings.gap)} onChange={(id) => set("gap", Number(id))} />)}
          {field("notice needed", <SelectBox label="Notice needed" options={choices([0, 1, 4, 24, 48], (value) => value ? `${value} hour${value === 1 ? "" : "s"}` : "none", settings.notice)} value={String(settings.notice)} onChange={(id) => set("notice", Number(id))} />)}
          {field("how far ahead", <SelectBox label="How far ahead" options={choices([7, 14, 30, 60], (value) => `${value} days`, settings.ahead)} value={String(settings.ahead)} onChange={(id) => set("ahead", Number(id))} />)}
          {field("bookings go to", <SelectBox label="Calendar for bookings" options={calendars.map((calendar) => ({ id: calendar.id, label: calendar.name }))} value={settings.calendarId ?? calendars[0]?.id ?? null} onChange={(id) => set("calendarId", id)} />)}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>cancel</Button>
          <Button type="submit" size="sm" disabled={busy}>save</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
