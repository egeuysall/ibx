"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { request } from "@/components/calendar/request";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Stored = { id: string; type: string };
type History = {
  title: string; startsAt: number; notes: string | null; recordings: Stored[];
  chat: Array<{ name: string; text: string; at: number; file: Stored | null }>;
  transcript: Array<{ name: string; text: string; at: number }>;
};
const TABS = ["summary", "transcript", "chat"] as const;
const widthKey = "ibx:meet-panel-width";
const clamp = (width: number) => Math.round(Math.min(Math.max(width, 320), window.innerWidth * 0.75));
const fileUrl = (file: Stored) => `/api/attachments/${file.id}/file`;
const time = (value: number) => new Date(value).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** A past meeting in a side panel that pushes the page over, like the terminal on the landing page. */
export function MeetingPanel({ code, onClose }: { code: string; onClose: () => void }) {
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number]>("summary");
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const saved = useRef(0);

  useEffect(() => {
    let stored = 0;
    try { stored = Number(localStorage.getItem(widthKey)); } catch { /* Storage may be unavailable. */ }
    saved.current = clamp(stored || window.innerWidth / 2);
    setWidth(saved.current);
    const frame = window.requestAnimationFrame(() => setOpen(true));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("keydown", onKey); };
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    document.documentElement.style.setProperty("--cli-workspace-width", `${width}px`);
    document.body.classList.add("ibx-cli-workspace-open");
    return () => document.body.classList.remove("ibx-cli-workspace-open");
  }, [open, width]);

  useEffect(() => {
    let stale = false;
    setHistory(null);
    setError("");
    request<History>(`/api/meet/${code}/record`)
      .then((data) => { if (!stale) setHistory(data); })
      .catch((reason: Error) => { if (!stale) setError(reason.message); });
    return () => { stale = true; };
  }, [code]);

  const resize = (next: number) => { saved.current = clamp(next); setWidth(saved.current); };
  const keep = () => {
    document.body.classList.remove("ibx-cli-workspace-resizing");
    try { localStorage.setItem(widthKey, String(saved.current)); } catch { /* Storage may be unavailable. */ }
  };
  const makeTodo = () => void request(`/api/meet/${code}/notes`, "POST").then(() => toast.success("Todo added."), (reason: Error) => toast.error(reason.message));
  const muted = "text-muted-foreground";

  return createPortal(
    <aside aria-label="meeting details" data-open={open} data-ready="true"
      className="cli-workspace-panel max-sm:w-screen! flex flex-col border-l border-border bg-background text-foreground">
      <div className="cli-workspace-resizer" role="separator" aria-label="resize meeting details" aria-orientation="vertical" aria-valuenow={width} tabIndex={0}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          resize(width + (event.key === "ArrowLeft" ? 24 : -24));
          keep();
        }}
        onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); document.body.classList.add("ibx-cli-workspace-resizing"); }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(window.innerWidth - event.clientX); }}
        onPointerUp={keep} onPointerCancel={keep} />
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4 font-mono text-xs">
        <div role="tablist" className="flex h-full items-stretch gap-5">
          {TABS.map((value) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
            className={cn("flex items-center border-b px-1", tab === value ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{value}</button>)}
        </div>
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onClose} aria-label="close meeting details">close</button>
      </header>
      <div className="shrink-0 border-b border-border px-4 py-3 font-mono">
        <h2 className="truncate text-sm">{history?.title ?? "meeting"}</h2>
        {history && <p className={cn("text-xs", muted)}>{new Date(history.startsAt).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, {time(history.startsAt)}</p>}
        {history?.recordings.map((file) => <video key={file.id} controls playsInline preload="metadata" src={fileUrl(file)} aria-label="meeting recording" className="mt-2 max-h-[40dvh] w-full rounded-md border border-border bg-muted/30 filter-none" />)}
        {history && history.recordings.length === 0 && <p className={cn("mt-2 text-xs", muted)}>no recording. it is made when you are in the meeting with recording on.</p>}
      </div>
      <div role="tabpanel" className="flex-1 overflow-y-auto px-4 py-4 font-mono text-xs leading-5">
        {error ? <p role="alert" className="text-destructive">{error}</p> : !history ? <p role="status" className={muted}>loading...</p>
          : tab === "summary" ? history.notes
            ? <div className="flex flex-col items-start gap-3"><p className="whitespace-pre-wrap">{history.notes}</p><Button size="sm" variant="outline" onClick={makeTodo}>create todo</Button></div>
            : <p className={muted}>no summary: nothing was said or typed while it was on.</p>
          : tab === "transcript" ? history.transcript.length
            ? <ol className="flex flex-col gap-3">{history.transcript.map((line, index) => <li key={index}><p className={muted}>{line.name} · {time(line.at)}</p><p className="break-words">{line.text}</p></li>)}</ol>
            : <p className={muted}>no transcript was kept.</p>
          : history.chat.length
            ? <ol className="flex flex-col gap-3">{history.chat.map((message, index) => <li key={index}>
                <p className={muted}>{message.name} · {time(message.at)}</p>
                {message.text && <p className="break-words">{message.text}</p>}
                {message.file && (message.file.type.startsWith("video/")
                  ? <video controls playsInline preload="metadata" src={fileUrl(message.file)} className="mt-1 max-h-48 w-full rounded-md border border-border filter-none" />
                  // A signed-in file route, which the image optimizer cannot fetch.
                  // eslint-disable-next-line @next/next/no-img-element
                  : <a href={fileUrl(message.file)} target="_blank" rel="noreferrer"><img src={fileUrl(message.file)} alt={`shared by ${message.name}`} className="mt-1 max-h-48 rounded-md border border-border filter-none" /></a>)}
              </li>)}</ol>
            : <p className={muted}>no chat messages.</p>}
      </div>
    </aside>, document.body);
}
