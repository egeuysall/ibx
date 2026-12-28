"use client";

import { useEffect, useRef, useState } from "react";
import { hold, keepChunk, upload, type Recording } from "./recordings";

export type RecordedSource = { id: string; name: string; stream: MediaStream; screen: boolean };

const WIDTH = 960;
const HEIGHT = 540;
const FRAME_MS = 66;

/**
 * Records the call in the owner's browser: everyone drawn onto one canvas with their sound mixed, then
 * uploaded to the owner's drive when it stops. Nothing extra runs on the server.
 */
export function useRecorder(code: string, active: boolean, sources: RecordedSource[]) {
  const [state, setState] = useState<"idle" | "recording" | "saving" | "saved" | "failed" | "unsupported">("idle");
  const [unsaved, setUnsaved] = useState<{ url: string; name: string } | null>(null);
  const [progress, setProgress] = useState(0);
  const latest = useRef(sources);
  useEffect(() => { latest.current = sources; });

  useEffect(() => {
    if (!active) return;
    if (typeof MediaRecorder === "undefined") return setState("unsupported");
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d");
    if (!context || !canvas.captureStream) return setState("unsupported");
    const audio = new AudioContext();
    void audio.resume();
    const mix = audio.createMediaStreamDestination();
    const heard = new Set<string>();
    const videos = new Map<string, HTMLVideoElement>();

    const videoOf = (stream: MediaStream) => {
      let video = videos.get(stream.id);
      if (!video) {
        video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        void video.play().catch(() => {});
        videos.set(stream.id, video);
      }
      return video;
    };
    const place = (source: RecordedSource, x: number, y: number, width: number, height: number) => {
      const video = videoOf(source.stream);
      if (video.videoWidth) {
        const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
        const [w, h] = [video.videoWidth * scale, video.videoHeight * scale];
        context.drawImage(video, x + (width - w) / 2, y + (height - h) / 2, w, h);
      }
      context.fillStyle = "#fff";
      context.font = "14px monospace";
      context.fillText(source.name.toLowerCase(), x + 8, y + height - 8, width - 16);
    };
    const draw = () => {
      for (const source of latest.current) for (const track of source.stream.getAudioTracks()) {
        if (heard.has(track.id)) continue;
        heard.add(track.id);
        audio.createMediaStreamSource(new MediaStream([track])).connect(mix);
      }
      context.fillStyle = "#111";
      context.fillRect(0, 0, WIDTH, HEIGHT);
      const stage = latest.current.find((source) => source.screen);
      if (stage) {
        place(stage, 0, 0, WIDTH, HEIGHT - 120);
        latest.current.filter((source) => source !== stage).forEach((source, index) => place(source, index * 213, HEIGHT - 120, 213, 120));
        return;
      }
      const columns = latest.current.length > 1 ? 2 : 1;
      const rows = Math.max(1, Math.ceil(latest.current.length / columns));
      latest.current.forEach((source, index) => place(source, (index % columns) * (WIDTH / columns), Math.floor(index / columns) * (HEIGHT / rows), WIDTH / columns, HEIGHT / rows));
    };

    // A worker keeps the frames coming while this tab is in the background, where page timers slow down.
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${FRAME_MS})`], { type: "text/javascript" }));
    const clock = new Worker(url);
    clock.onmessage = draw;
    draw();

    const stream = canvas.captureStream(1000 / FRAME_MS);
    for (const track of mix.stream.getAudioTracks()) stream.addTrack(track);
    const type = ["video/mp4", "video/webm"].find((value) => MediaRecorder.isTypeSupported(value));
    if (!type) return setState("unsupported");
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 500_000, audioBitsPerSecond: 48_000 });
    const chunks: Blob[] = [];
    const startedAt = new Date();
    const recording: Recording = { id: `${code}-${startedAt.getTime()}`, code, type, name: `recording ${startedAt.toISOString().slice(0, 16).replace(/[T:]/g, "-")}.${type.slice(6)}` };
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    void hold(recording.id, () => held);
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      chunks.push(data);
      void keepChunk(recording, data).catch((reason) => console.error("meet.recording.keep", reason));
    };
    recorder.onstop = () => {
      clock.terminate();
      URL.revokeObjectURL(url);
      stream.getTracks().forEach((track) => track.stop());
      void audio.close();
      const file = new File(chunks, recording.name, { type });
      if (!file.size) { release(); return setState("idle"); }
      setState("saving");
      void upload(recording, file, setProgress)
        .then(() => setState("saved"), (reason) => {
          console.error("meet.recording.upload", reason);
          setUnsaved({ url: URL.createObjectURL(file), name: file.name });
          setState("failed");
        })
        .finally(release);
    };
    recorder.start(5_000);
    setState("recording");
    return () => { if (recorder.state !== "inactive") recorder.stop(); };
  }, [active, code]);

  // Leaving the page now would lose the recording.
  useEffect(() => {
    if (state !== "recording" && state !== "saving") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return { state, unsaved, percent: Math.round(progress * 100) };
}
