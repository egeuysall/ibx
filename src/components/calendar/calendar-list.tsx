"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { EVENT_COLORS, type CalendarInfo, type EventColor } from "@/lib/calendar";
import { CHECK_CLASSES, COLOR_DOTS, TODO_COLOR } from "./items";
import { SelectBox } from "./pickers";
import { request } from "./request";

export function CalendarList({ calendars, hidden, onShow, onEdit, onShare }: {
  calendars: CalendarInfo[]; hidden: string[];
  onShow: (id: string, visible: boolean) => void;
  onEdit: (calendar: CalendarInfo | "new") => void;
  onShare: (calendar: CalendarInfo) => void;
}) {
  const row = (id: string, name: string, color: EventColor, action?: React.ReactNode) => <li key={id} className="flex min-h-7 items-center gap-2">
    <Label className="min-w-0 flex-1 gap-2 text-xs font-normal">
      <Checkbox checked={!hidden.includes(id)} onCheckedChange={(checked) => onShow(id, checked === true)} className={CHECK_CLASSES[color]} />
      <span className="truncate">{name}</span>
    </Label>
    {action}
  </li>;
  return <div className="flex flex-col gap-1">
    <ul aria-label="Calendars" className="flex flex-col">
      {calendars.map((calendar) => row(calendar.id, calendar.name, calendar.color,
        <span className="flex shrink-0">
          <Button type="button" variant="ghost" size="xs" aria-label={`Share ${calendar.name}`} onClick={() => onShare(calendar)}>{calendar.shareToken ? "shared" : "share"}</Button>
          <Button type="button" variant="ghost" size="xs" aria-label={`Edit ${calendar.name}`} onClick={() => onEdit(calendar)}>edit</Button>
        </span>))}
      {row("todos", "todo blocks", TODO_COLOR)}
    </ul>
    <Button type="button" variant="ghost" size="xs" className="self-start" onClick={() => onEdit("new")}>+ new calendar</Button>
  </div>;
}

export function CalendarDialog({ calendar, canDelete, onClose, onChanged }: {
  calendar: CalendarInfo | null; canDelete: boolean; onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState(calendar?.name ?? "");
  const [color, setColor] = useState<EventColor>(calendar?.color ?? "g1");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const link = calendar?.url ?? null;

  async function run(action: () => Promise<unknown>, close: boolean) {
    setBusy(true);
    try {
      await action();
      await onChanged();
      if (close) onClose();
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not save."); }
    finally { setBusy(false); }
  }
  const copy = (value: string) => void navigator.clipboard.writeText(value).then(() => toast.success("Link copied."), () => toast.error("Could not copy."));

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>{calendar ? "edit calendar" : "new calendar"}</DialogTitle></DialogHeader>
      <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void run(() => request(calendar ? `/api/calendars/${calendar.id}` : "/api/calendars", calendar ? "PATCH" : "POST", { name, color }), true);
      }}>
        <Input autoFocus aria-label="Name" placeholder="name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} className="h-8 border border-border bg-background px-2" />
        <SelectBox label="Color" options={EVENT_COLORS.map((id, index) => ({ id, label: `shade ${index + 1}`, dot: COLOR_DOTS[id] }))} value={color} onChange={(id) => setColor(id as EventColor)} />
        {calendar && <div className="flex flex-col gap-2 border-t border-border pt-3">
          <Label className="justify-between text-xs font-normal">anyone with the link can view
            <Switch checked={!!link} disabled={busy} onCheckedChange={(shared) => void run(() => request(`/api/calendars/${calendar.id}`, "PATCH", { shared }), false)} />
          </Label>
          {link && <>
            <p className="truncate text-xs text-muted-foreground">{link}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="xs" onClick={() => copy(link)}>copy link</Button>
              <Button type="button" variant="outline" size="xs" onClick={() => copy(`${link}/feed`)}>copy subscribe link</Button>
            </div>
            <p className="text-xs text-muted-foreground">shows titles and times only. notes, files and todos stay private.</p>
          </>}
        </div>}
        <div className="flex items-center gap-2 pt-1">
          {calendar && canDelete && <Button type="button" variant="destructive" size="sm" disabled={busy}
            onClick={() => { if (confirming) void run(() => request(`/api/calendars/${calendar.id}`, "DELETE"), true); else setConfirming(true); }}>
            {confirming ? "confirm" : "delete"}
          </Button>}
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onClose}>cancel</Button>
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>save</Button>
        </div>
        {confirming && <p className="text-xs text-muted-foreground">its events move to your first other calendar.</p>}
      </form>
    </DialogContent>
  </Dialog>;
}
