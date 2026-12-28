"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FilesShell } from "@/components/files/files-shell";
import { request } from "@/components/calendar/request";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Toaster } from "@/components/ui/sonner";
import { MAX_PEERS, MEETING_MS, meetingState, type BookingSettings } from "@/lib/meet";
import { BookingSettingsDialog } from "./booking-settings";
import { MeetingPanel } from "./meeting-panel";
import { recover } from "./recordings";

type Home = {
  used: number; limit: number; booking: boolean; settings: BookingSettings; username: string | null;
  meetings: Array<{ code: string; title: string; startsAt: number; startedAt: number | null; url: string }>;
  past: Array<{ code: string; title: string; startsAt: number; hasNotes: boolean }>;
};
const when = (value: number) => new Date(value).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).toLowerCase();

export function MeetHome() {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState("");
  const [configuring, setConfiguring] = useState(false);
  const failed = (reason: unknown) => toast.error(reason instanceof Error ? reason.message : "Something went wrong.");

  async function setBooking(on: boolean) {
    try {
      await request("/api/meet", "PATCH", { booking: on });
      setHome((current) => current && { ...current, booking: on });
    } catch (reason) { failed(reason); }
  }
  // A search result links straight to a meeting.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("summary");
    if (code && /^[A-Za-z0-9_-]{16}$/.test(code)) setViewing(code);
  }, []);
  const closePanel = useCallback(() => setViewing(""), []);

  // A recording whose tab closed before it uploaded is sent now.
  useEffect(() => {
    void recover().then((saved) => { if (saved) toast.success("Saved a recording that had not finished uploading."); }, (reason) => console.error("meet.recording.recover", reason));
  }, []);

  useEffect(() => {
    const load = () => void request<Home>("/api/meet").then((data) => { setHome(data); setError(""); }).catch((reason: Error) => setError(reason.message));
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);

  async function start() {
    setBusy(true);
    try {
      const { url } = await request<{ url: string }>("/api/meet", "POST");
      router.push(new URL(url).pathname);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not start a meeting.");
      setBusy(false);
    }
  }

  const copy = (url: string) => void navigator.clipboard.writeText(url)
    .then(() => toast.success("Meeting link copied."), () => toast.error("Could not copy."));
  const left = home ? home.limit - home.used : 0;

  return <FilesShell username={null} terminalStorageKey="ibx:terminal:v1:meet" title="meet" active="/meet">
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" disabled={busy || !home || left === 0} onClick={() => void start()}>{busy ? "starting..." : "start instant meeting"}</Button>
      <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/calendar" />}>schedule in calendar</Button>
      {home && <p className="text-xs text-muted-foreground">{left} of {home.limit} left today · {MEETING_MS / 60_000} minutes, up to {MAX_PEERS} people</p>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {home?.username && <div className="flex flex-wrap items-center gap-3">
      <Label className="gap-2 text-xs font-normal"><Switch checked={home.booking} onCheckedChange={(on) => void setBooking(on)} />anyone can book me</Label>
      <Button size="sm" variant="outline" onClick={() => setConfiguring(true)}>booking settings</Button>
      {home.booking && <Button size="sm" variant="ghost" onClick={() => copy(`${window.location.origin}/${home.username}/meet`)}>copy booking link</Button>}
      <Button size="sm" variant="ghost" onClick={() => copy(`${window.location.origin}/${home.username}/meeting`)}>copy my meeting link</Button>
    </div>}
    {home && <ul aria-label="Meetings" className="-mx-4 border-t border-border md:-mx-6">
      {home.meetings.map((meeting) => <li key={meeting.code} className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-sm md:px-6">
        <span className="min-w-0 flex-1 truncate">{meeting.title}</span>
        <span className="text-xs text-muted-foreground">{meetingState(meeting, Date.now()) === "open" ? "open now" : when(meeting.startsAt)}</span>
        <Button size="sm" variant="ghost" onClick={() => copy(meeting.url)}>copy link</Button>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href={new URL(meeting.url).pathname} />}>open</Button>
      </li>)}
      {home.meetings.length === 0 && <li className="px-4 py-3 text-xs text-muted-foreground md:px-6">no upcoming meetings.</li>}
    </ul>}
    {home && home.past.length > 0 && <>
      <h2 className="text-xs text-muted-foreground">past meetings</h2>
      <ul aria-label="Past meetings" className="-mx-4 border-t border-border md:-mx-6">
        {home.past.map((meeting) => <li key={meeting.code} className="border-b border-border">
          <button type="button" aria-expanded={viewing === meeting.code} onClick={() => setViewing(meeting.code)}
            className="flex w-full flex-wrap items-center gap-x-3 px-4 py-2.5 text-left text-sm hover:bg-muted/50 aria-expanded:bg-muted md:px-6">
            <span className="min-w-0 grow basis-32 truncate">{meeting.title}</span>
            <span className="text-xs text-muted-foreground">{when(meeting.startsAt)}</span>
          </button>
        </li>)}
      </ul>
    </>}
    {home && configuring && <BookingSettingsDialog initial={home.settings} onClose={() => setConfiguring(false)} onSaved={(settings) => setHome({ ...home, settings })} />}
    {viewing && <MeetingPanel code={viewing} onClose={closePanel} />}
    <Toaster position="bottom-right" />
  </FilesShell>;
}
