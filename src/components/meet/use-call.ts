"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_FILE_BYTES, CHAT_FILE_TYPES, NOTES_SLICE_MS } from "@/lib/meet";

/** A free public STUN server. Media then flows straight between the browsers. */
const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] };

export type Participant = { id: string; name: string; stream: MediaStream; connected: boolean; sharing: boolean };
export type ChatFile = { id: string; type: string; url: string };
export type ChatMessage = { id: number; from: string; text: string; mine: boolean; file?: ChatFile };

type Peer = Participant & { pc: RTCPeerConnection; channel?: RTCDataChannel; since: number };

async function post<T>(code: string, body: unknown, keepalive = false): Promise<T> {
  const response = await fetch(`/api/meet/${code}`, { method: "POST", keepalive, cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error ?? "Request failed.");
  return payload as T;
}

/** Waiting for all network candidates lets the whole offer travel as one message instead of many. */
const gathered = (pc: RTCPeerConnection) => new Promise<void>((resolve) => {
  const done = () => { if (pc.iceGatheringState === "complete") resolve(); };
  pc.addEventListener("icegatheringstatechange", done);
  window.setTimeout(resolve, 2_500);
  done();
});

export function useCall(code: string) {
  const [status, setStatus] = useState<"lobby" | "joining" | "live" | "ended">("lobby");
  const [error, setError] = useState("");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [endsAt, setEndsAt] = useState(0);
  const [media, setMedia] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [notes, setNotes] = useState(false);
  const [sendingFile, setSendingFile] = useState(false);
  const flush = useRef<() => Promise<unknown>>(() => Promise.resolve());

  const peers = useRef(new Map<string, Peer>());
  const names = useRef(new Map<string, string>());
  const local = useRef<MediaStream | null>(null);
  const shared = useRef<MediaStream | null>(null);
  const me = useRef<{ peerId: string; secret: string; name: string } | null>(null);
  const outbox = useRef<Array<{ to: string; data: string }>>([]);
  const poke = useRef<() => void>(() => {});
  const alive = useRef(false);
  const messageId = useRef(0);

  const publish = useCallback(() => setParticipants([...peers.current.values()]
    .map(({ id, name, stream, connected, sharing }) => ({ id, name, stream, connected, sharing }))), []);

  const videoTrack = () => shared.current?.getVideoTracks()[0] ?? local.current?.getVideoTracks()[0] ?? null;

  const drop = useCallback((id: string) => {
    const peer = peers.current.get(id);
    if (!peer) return;
    peers.current.delete(id);
    peer.pc.close();
    publish();
  }, [publish]);

  const identity = () => me.current && { peerId: me.current.peerId, secret: me.current.secret };
  /** Fetches a shared file with this browser's own seat in the meeting and shows it in the chat. */
  const receiveFile = useCallback(async (from: string, fileId: string, mine: boolean) => {
    const seat = identity();
    if (!seat) return;
    const response = await fetch(`/api/meet/${code}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "file", fileId, ...seat }) });
    if (!response.ok) return;
    const blob = await response.blob();
    setMessages((current) => [...current.slice(-199), { id: messageId.current++, from, mine, text: "", file: { id: fileId, type: blob.type, url: URL.createObjectURL(blob) } }]);
  }, [code]);

  const wire = useCallback((peer: Peer, channel: RTCDataChannel) => {
    peer.channel = channel;
    channel.onopen = () => channel.send(JSON.stringify({ type: "screen", on: !!shared.current }));
    channel.onmessage = ({ data }) => {
      try {
        const message = JSON.parse(String(data)) as { type: string; text?: string; on?: boolean; fileId?: string };
        if (message.type === "chat" && typeof message.text === "string") {
          setMessages((current) => [...current.slice(-199), { id: messageId.current++, from: peer.name, text: message.text!.slice(0, 500), mine: false }]);
        } else if (message.type === "file" && typeof message.fileId === "string") void receiveFile(peer.name, message.fileId, false);
        else if (message.type === "screen") { peer.sharing = message.on === true; publish(); }
        else if (message.type === "bye") drop(peer.id);
      } catch { /* Ignore anything that is not ours. */ }
    };
  }, [drop, publish, receiveFile]);

  const connect = useCallback((id: string) => {
    drop(id);
    const pc = new RTCPeerConnection(ICE);
    const peer: Peer = { id, name: names.current.get(id) ?? "guest", stream: new MediaStream(), connected: false, sharing: false, pc, since: Date.now() };
    peers.current.set(id, peer);
    pc.ontrack = ({ track }) => { peer.stream.addTrack(track); publish(); };
    pc.ondatachannel = ({ channel }) => wire(peer, channel);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") return drop(id);
      peer.connected = pc.connectionState === "connected";
      publish();
    };
    publish();
    return peer;
  }, [drop, publish, wire]);

  const send = useCallback(async (peer: Peer) => {
    await gathered(peer.pc);
    outbox.current.push({ to: peer.id, data: JSON.stringify(peer.pc.localDescription) });
    poke.current();
  }, []);

  /** The newcomer offers to everyone already there, so two browsers never offer to each other at once. */
  const offer = useCallback(async (id: string) => {
    const peer = connect(id);
    // Both kinds are negotiated up front, so turning things on or sharing a screen never renegotiates.
    const streams = local.current ? [local.current] : [];
    peer.pc.addTransceiver(local.current?.getAudioTracks()[0] ?? "audio", { direction: "sendrecv", streams });
    peer.pc.addTransceiver(videoTrack() ?? "video", { direction: "sendrecv", streams });
    wire(peer, peer.pc.createDataChannel("meet"));
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    await send(peer);
  }, [connect, send, wire]);

  const receive = useCallback(async (from: string, data: string) => {
    const description = JSON.parse(data) as RTCSessionDescriptionInit;
    if (description.type === "answer") {
      await peers.current.get(from)?.pc.setRemoteDescription(description);
      return;
    }
    const peer = connect(from);
    await peer.pc.setRemoteDescription(description);
    for (const transceiver of peer.pc.getTransceivers()) {
      transceiver.direction = "sendrecv";
      await transceiver.sender.replaceTrack(transceiver.receiver.track.kind === "audio" ? local.current?.getAudioTracks()[0] ?? null : videoTrack());
    }
    await peer.pc.setLocalDescription(await peer.pc.createAnswer());
    await send(peer);
  }, [connect, send]);

  const hangUp = useCallback(() => {
    const identity = me.current;
    if (!identity) return;
    // The last slice of audio has to be sent while this browser still has its seat.
    const written = flush.current();
    alive.current = false;
    me.current = null;
    for (const peer of peers.current.values()) {
      if (peer.channel?.readyState === "open") peer.channel.send(JSON.stringify({ type: "bye" }));
      peer.pc.close();
    }
    peers.current.clear();
    void written.finally(() => post(code, { action: "leave", peerId: identity.peerId, secret: identity.secret }, true).catch(() => {}));
    const streams = [local.current, shared.current];
    // Stopped a moment later so the recorder can finish its file first.
    window.setTimeout(() => { for (const stream of streams) stream?.getTracks().forEach((track) => track.stop()); }, 200);
    local.current = null;
    shared.current = null;
    setMedia(null);
    setScreen(null);
    publish();
    setStatus("ended");
  }, [code, publish]);

  async function join(name: string) {
    setStatus("joining");
    setError("");
    const video = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 24 } };
    // A refused camera still leaves audio, and refusing both still lets you watch and chat.
    local.current = await navigator.mediaDevices?.getUserMedia({ audio: true, video })
      .catch(() => navigator.mediaDevices.getUserMedia({ audio: true }))
      .catch(() => null) ?? null;
    setMedia(local.current);
    setMic(!!local.current?.getAudioTracks().length);
    setCamera(!!local.current?.getVideoTracks().length);
    try {
      const joined = await post<{ peerId: string; secret: string; endsAt: number; now: number; notes: boolean; peers: Array<{ id: string; name: string }> }>(code, { action: "join", name });
      me.current = { peerId: joined.peerId, secret: joined.secret, name };
      alive.current = true;
      setNotes(joined.notes);
      // The server's clock decides the end, whatever this computer thinks the time is.
      setEndsAt(Date.now() + (joined.endsAt - joined.now));
      setStatus("live");
      for (const peer of joined.peers) { names.current.set(peer.id, peer.name); void offer(peer.id); }
    } catch (reason) {
      local.current?.getTracks().forEach((track) => track.stop());
      local.current = null;
      setMedia(null);
      setError(reason instanceof Error ? reason.message : "Could not join.");
      setStatus("lobby");
    }
  }

  // Polls quickly while someone is still connecting, slowly once everyone is.
  useEffect(() => {
    if (status !== "live") return;
    let timer = 0;
    let running = false;
    let again = false;
    const tick = async () => {
      if (running) { again = true; return; }
      running = true;
      window.clearTimeout(timer);
      const identity = me.current;
      const sending = outbox.current.splice(0, 4);
      try {
        if (identity) {
          const result = await post<{ ended?: boolean; notes: boolean; signals: Array<{ from: string; data: string }>; peers: Array<{ id: string; name: string }> }>(
            code, { action: "sync", peerId: identity.peerId, secret: identity.secret, send: sending });
          if (result.ended) return hangUp();
          setNotes(result.notes);
          for (const peer of result.peers) names.current.set(peer.id, peer.name);
          for (const signal of result.signals) await receive(signal.from, signal.data).catch(() => drop(signal.from));
          const present = new Set(result.peers.map((peer) => peer.id));
          for (const peer of peers.current.values()) if (!peer.connected && !present.has(peer.id) && Date.now() - peer.since > 15_000) drop(peer.id);
        }
      } catch { outbox.current.unshift(...sending); }
      running = false;
      if (!alive.current) return;
      const settling = again || outbox.current.length > 0 || [...peers.current.values()].some((peer) => !peer.connected);
      const delay = again || outbox.current.length ? 200 : settling || peers.current.size === 0 ? 2_500 : 7_000;
      again = false;
      timer = window.setTimeout(() => void tick(), delay);
    };
    poke.current = () => void tick();
    void tick();
    return () => { window.clearTimeout(timer); poke.current = () => {}; };
  }, [status, code, drop, hangUp, receive]);

  // While notes are on, each browser sends only its own microphone, in slices that are complete files.
  useEffect(() => {
    const track = media?.getAudioTracks()[0];
    // Held from the start: hanging up forgets the seat before the last slice has been handed over.
    const seat = identity();
    if (status !== "live" || !notes || !mic || !track || !seat || typeof MediaRecorder === "undefined") return;
    let recorder: MediaRecorder | null = null;
    let timer = 0;
    let stopped = false;
    let sent: Promise<unknown> = Promise.resolve();
    const record = () => {
      const current = new MediaRecorder(new MediaStream([track]), { audioBitsPerSecond: 24_000 });
      recorder = current;
      current.ondataavailable = ({ data }) => {
        if (data.size < 2_000 || data.size > 1_400_000) return;
        sent = new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
          reader.onerror = reject;
          reader.readAsDataURL(data);
        }).then((audio) => post(code, { action: "transcribe", audio, ...seat })).catch(() => {});
      };
      current.start();
      timer = window.setTimeout(() => { current.stop(); if (!stopped) record(); }, NOTES_SLICE_MS);
    };
    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      const current = recorder;
      if (!current || current.state === "inactive") return sent;
      return new Promise<void>((resolve) => { current.addEventListener("stop", () => resolve(), { once: true }); current.stop(); }).then(() => sent);
    };
    try { record(); } catch { return; }
    flush.current = stop;
    return () => { void stop(); flush.current = () => Promise.resolve(); };
  }, [status, notes, mic, media, code]);

  useEffect(() => {
    if (status !== "live") return;
    const timer = window.setTimeout(hangUp, Math.max(0, endsAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [status, endsAt, hangUp]);

  useEffect(() => {
    window.addEventListener("pagehide", hangUp);
    return () => { window.removeEventListener("pagehide", hangUp); hangUp(); };
  }, [hangUp]);

  function toggle(kind: "audio" | "video") {
    const tracks = kind === "audio" ? local.current?.getAudioTracks() : local.current?.getVideoTracks();
    if (!tracks?.length) return;
    const on = !tracks[0].enabled;
    for (const track of tracks) track.enabled = on;
    (kind === "audio" ? setMic : setCamera)(on);
  }

  const broadcast = (message: unknown) => {
    for (const peer of peers.current.values()) if (peer.channel?.readyState === "open") peer.channel.send(JSON.stringify(message));
  };

  async function sendVideo() {
    for (const peer of peers.current.values()) {
      const transceiver = peer.pc.getTransceivers().find((item) => item.receiver.track.kind === "video");
      await transceiver?.sender.replaceTrack(videoTrack());
    }
    setScreen(shared.current);
    broadcast({ type: "screen", on: !!shared.current });
  }

  async function toggleScreen() {
    if (shared.current) {
      shared.current.getTracks().forEach((track) => track.stop());
      shared.current = null;
      return sendVideo();
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 15 } } }).catch(() => null);
    if (!stream) return;
    shared.current = stream;
    // The browser's own "stop sharing" bar ends the track without telling the page otherwise.
    stream.getVideoTracks()[0].onended = () => { shared.current = null; void sendVideo(); };
    await sendVideo();
  }

  function chat(text: string) {
    const clean = text.trim().slice(0, 500);
    if (!clean) return;
    broadcast({ type: "chat", text: clean });
    const seat = identity();
    if (notes && seat) void post(code, { action: "line", text: `(chat) ${clean}`, ...seat }).catch(() => {});
    setMessages((current) => [...current.slice(-199), { id: messageId.current++, from: "you", text: clean, mine: true }]);
  }

  /** The file goes into the meeting owner's drive; the others are only told its id. */
  async function sendFile(file: File) {
    const seat = identity();
    if (!seat) return;
    if (!CHAT_FILE_TYPES.includes(file.type) || file.size > CHAT_FILE_BYTES) throw new Error(`Send an image or video up to ${CHAT_FILE_BYTES / 1024 / 1024} MB.`);
    setSendingFile(true);
    try {
      const response = await fetch(`/api/meet/${code}/files?name=${encodeURIComponent(file.name || "file")}`, {
        method: "POST", headers: { "Content-Type": file.type, "x-peer-id": seat.peerId, "x-peer-secret": seat.secret }, body: file,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Upload failed.");
      const { id } = payload as { id: string };
      broadcast({ type: "file", fileId: id });
      await receiveFile("you", id, true);
    } finally { setSendingFile(false); }
  }

  return { notes, sendingFile, sendFile, status, error, participants, messages, endsAt, media, screen, mic, camera, join, leave: hangUp, toggle, toggleScreen, chat };
}
