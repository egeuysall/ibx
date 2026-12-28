"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/sonner";
import { useTheme } from "@/hooks/useTheme";
import { CHAT_FILE_TYPES, MAX_PEERS, MEETING_MS } from "@/lib/meet";
import { request } from "@/components/calendar/request";
import { cn } from "@/lib/utils";
import { useCall } from "./use-call";
import { useRecorder } from "./use-recorder";

function Video({ stream, label, muted, contain, mirrored, className }: {
  stream: MediaStream | null; label: string; muted?: boolean; contain?: boolean; mirrored?: boolean; className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <figure className={cn("relative min-h-0 min-w-0 overflow-hidden rounded-md border border-border bg-muted/30", className)}>
    <video ref={ref} autoPlay playsInline muted={muted} className={cn("filter-none h-full w-full", contain ? "object-contain" : "object-cover", mirrored && "-scale-x-100")} />
    <figcaption className="absolute bottom-1 left-1 max-w-[90%] truncate rounded-sm bg-background/80 px-1.5 py-0.5 text-xs">{label}</figcaption>
  </figure>;
}

export function MeetingRoom({ code, title }: { code: string; title: string }) {
  return <><Room code={code} title={title} /><Toaster position="top-center" /></>;
}

function Room({ code, title }: { code: string; title: string }) {
  useTheme();
  const call = useCall(code);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [owner, setOwner] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { state: recording, unsaved, percent } = useRecorder(code, owner && call.status === "live", [
    ...(call.media ? [{ id: "me", name: name.trim() || "you", stream: call.media, screen: false }] : []),
    ...(call.screen ? [{ id: "my-screen", name: "shared screen", stream: call.screen, screen: true }] : []),
    ...call.participants.map((person) => ({ id: person.id, name: person.name, stream: person.stream, screen: person.sharing })),
  ]);
  // Asked again on joining: missing it once would mean the whole call goes unrecorded.
  useEffect(() => { if (!owner) void request<{ owner: boolean }>(`/api/meet/${code}`).then((data) => setOwner(data.owner)).catch(() => {}); }, [code, owner, call.status]);
  const failed = (reason: unknown) => toast.error(reason instanceof Error ? reason.message : "Something went wrong.");
  const sendFile = (file: File | undefined) => { if (file) void call.sendFile(file).catch(failed); };
  const endForAll = () => {
    if (!confirmEnd) return setConfirmEnd(true);
    // Sends this browser's last words before closing the meeting, so they make the notes.
    call.leave();
    void request(`/api/meet/${code}`, "DELETE").catch(failed);
  };
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { try { setName(localStorage.getItem("ibx:meet:name") ?? ""); } catch { /* Storage may be unavailable. */ } }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); if (chatOpen) setSeen(call.messages.length); }, [call.messages.length, chatOpen]);

  const copy = () => void navigator.clipboard.writeText(window.location.href).then(() => toast.success("Meeting link copied."), () => toast.error("Could not copy."));

  if (call.status === "lobby" || call.status === "joining") return <main className="flex min-h-dvh items-center justify-center p-4">
    <form className="flex w-full max-w-xs flex-col gap-3" onSubmit={(event) => {
      event.preventDefault();
      if (!name.trim()) return;
      try { localStorage.setItem("ibx:meet:name", name.trim()); } catch { /* Storage may be unavailable. */ }
      void call.join(name.trim());
    }}>
      <h1 className="text-sm">{title}</h1>
      <p className="text-xs text-muted-foreground">up to {MAX_PEERS} people, {MEETING_MS / 60_000} minutes. your camera and microphone turn on when you join.</p>
      <p className="text-xs text-muted-foreground">the meeting is recorded, transcribed by cloudflare ai and summarized, and the chat is kept. only the owner sees these.</p>
      <Input autoFocus aria-label="Your name" placeholder="your name" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} className="h-8 border border-border bg-background px-2" />
      {call.error && <p role="alert" className="text-xs text-destructive">{call.error}</p>}
      <Button type="submit" size="sm" disabled={!name.trim() || call.status === "joining"}>{call.status === "joining" ? "joining..." : "join"}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={copy}>copy link</Button>
    </form>
  </main>;

  if (call.status === "ended") return <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-sm">
    <p>you left the meeting.</p>
    {recording === "saving" && <p role="status" className="text-xs text-muted-foreground">saving the recording, {percent}%. keep this tab open.</p>}
    {recording === "saved" && <p role="status" className="text-xs text-muted-foreground">recording saved.</p>}
    {recording === "failed" && <p role="alert" className="text-xs text-destructive">the recording could not be uploaded. it is kept in this browser and tried again when you open meet.{unsaved && <> <a href={unsaved.url} download={unsaved.name} className="underline underline-offset-2">download it</a></>}</p>}
    {/* Leaving now would drop the warning about closing the tab while it uploads. */}
    {owner && recording !== "saving" && <Button variant="outline" size="sm" render={<Link href="/meet" />} nativeButton={false}>back to meet</Button>}
  </main>;

  const left = Math.max(0, Math.round((call.endsAt - now) / 1000));
  const presenter = call.participants.find((person) => person.sharing);
  const stage = call.screen ? { stream: call.screen, label: "your screen", id: "me" } : presenter ? { stream: presenter.stream, label: `${presenter.name}'s screen`, id: presenter.id } : null;
  const others = call.participants.filter((person) => person.id !== stage?.id);
  const tiles = others.length + (stage && stage.id !== "me" ? 0 : 1);
  const unread = chatOpen ? 0 : call.messages.slice(seen).filter((message) => !message.mine).length;

  return <main className="flex h-dvh min-w-0 flex-col">
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
      <h1 className="min-w-0 truncate text-sm">{title}</h1>
      <span className="text-xs tabular-nums text-muted-foreground" aria-label="Time left">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left</span>
      <span role="status" className="min-w-0 truncate text-xs text-muted-foreground">{!owner ? "recorded" : recording === "unsupported" ? "this browser cannot record" : recording === "recording" ? "recording" : "starting recording..."}</span>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={copy}>copy link</Button>
    </header>
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <section aria-label="Video" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-2">
        {stage && <Video stream={stage.stream} label={stage.label} muted contain className="flex-1" />}
        {/* The presenter's sound comes from here, since the stage stays muted. */}
        {/* Beside a shared screen the others keep their shape and scroll, rather than being squeezed. */}
        <div className={cn("min-h-0 gap-2", stage ? "flex h-32 shrink-0 overflow-x-auto *:aspect-video *:h-full *:shrink-0 md:h-40" : cn("grid flex-1 auto-rows-fr", tiles > 1 && "md:grid-cols-2"))}>
          {/* Already on the stage, but still mounted here because this element carries their sound. */}
          {presenter && <Video stream={presenter.stream} label={presenter.name} className="hidden" />}
          {others.filter((person) => person.id !== presenter?.id).map((person) => <Video key={person.id} stream={person.stream} label={person.connected ? person.name : `${person.name} (connecting)`} />)}
          <Video stream={call.media} label="you" muted mirrored />
        </div>
      </section>
      {chatOpen && <aside aria-label="Chat" className="flex h-64 shrink-0 flex-col border-t border-border md:h-auto md:w-72 md:border-t-0 md:border-l">
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs">
          {call.messages.length === 0 && <p className="text-muted-foreground">messages go straight to the people here. images and videos are saved to the owner's drive.</p>}
          {call.messages.map((message) => <div key={message.id} className="break-words"><span className="text-muted-foreground">{message.from}: </span>{message.text}
            {message.file && (message.file.type.startsWith("video/")
              ? <video controls playsInline src={message.file.url} onLoadedMetadata={() => end.current?.scrollIntoView({ block: "nearest" })} className="filter-none mt-1 max-h-48 w-full rounded-md border border-border" />
              // A blob URL from this page, which the image optimizer cannot fetch.
              // eslint-disable-next-line @next/next/no-img-element
              : <a href={message.file.url} target="_blank" rel="noreferrer"><img src={message.file.url} alt={`shared by ${message.from}`} onLoad={() => end.current?.scrollIntoView({ block: "nearest" })} className="filter-none mt-1 max-h-48 rounded-md border border-border" /></a>)}
          </div>)}
          <div ref={end} />
        </div>
        <form className="flex gap-2 border-t border-border p-2" onSubmit={(event) => { event.preventDefault(); call.chat(draft); setDraft(""); }}>
          <input ref={picker} type="file" hidden accept={CHAT_FILE_TYPES.join(",")} onChange={(event) => { sendFile(event.target.files?.[0]); event.target.value = ""; }} />
          <Button type="button" variant="outline" size="sm" aria-label="Send an image or video" disabled={call.sendingFile} onClick={() => picker.current?.click()}>{call.sendingFile ? "..." : "+"}</Button>
          <Input aria-label="Message" placeholder="message" value={draft} maxLength={500} onChange={(event) => setDraft(event.target.value)} onPaste={(event) => { const file = event.clipboardData.files[0]; if (file) { event.preventDefault(); sendFile(file); } }} className="h-8 min-w-0 flex-1 border border-border bg-background px-2" />
          <Button type="submit" size="sm" disabled={!draft.trim()}>send</Button>
        </form>
      </aside>}
    </div>
    <footer className="flex shrink-0 flex-wrap justify-center gap-2 border-t border-border p-2">
      <Button variant="outline" size="sm" aria-pressed={!call.mic} disabled={!call.media?.getAudioTracks().length} onClick={() => call.toggle("audio")}>{call.mic ? "mute" : "unmute"}</Button>
      <Button variant="outline" size="sm" aria-pressed={!call.camera} disabled={!call.media?.getVideoTracks().length} onClick={() => call.toggle("video")}>{call.camera ? "camera off" : "camera on"}</Button>
      {typeof navigator.mediaDevices?.getDisplayMedia === "function" && <Button variant="outline" size="sm" aria-pressed={!!call.screen} onClick={() => void call.toggleScreen()}>{call.screen ? "stop sharing" : "share screen"}</Button>}
      <Button variant="outline" size="sm" aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>chat{unread > 0 ? ` (${unread})` : ""}</Button>
      <Button variant="destructive" size="sm" onClick={call.leave}>leave</Button>
      {owner && <Button variant="destructive" size="sm" onClick={endForAll}>{confirmEnd ? "end it for everyone?" : "end meeting"}</Button>}
    </footer>
  </main>;
}
