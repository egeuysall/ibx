import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { AI_CALLS_PER_MEETING, bookingSlots, CHAT_FILES_PER_MEETING, DEFAULT_BOOKING, MAX_BOOKING_DAYS, EARLY_JOIN_MS, MAX_PEERS, MEETING_MS, MEETINGS_PER_DAY, meetingDay, meetingState, PEER_STALE_MS } from "../src/lib/meet";
import { occurrences } from "../src/lib/calendar";
import { requireServerToken } from "./serverAuth";

const owner = { serverToken: v.string(), ownerKey: v.union(v.string(), v.null()) };
const member = { serverToken: v.string(), code: v.string(), peerId: v.string(), secret: v.string() };
const MAX_JOINS = 40;
const MAX_WAITING_SIGNALS = 20;

const byCode = (ctx: QueryCtx, code: string) => ctx.db.query("meetings").withIndex("by_code", (q) => q.eq("code", code)).unique();
const settingsOf = (ctx: QueryCtx, ownerKey: string | null) => ctx.db.query("meetingSettings").withIndex("by_ownerKey", (q) => q.eq("ownerKey", ownerKey)).unique();

function bookingSettings(row: Doc<"meetingSettings"> | null) {
  return {
    timezone: row?.timezone ?? DEFAULT_BOOKING.timezone, week: row?.week ?? DEFAULT_BOOKING.week, gap: row?.gap ?? DEFAULT_BOOKING.gap,
    notice: row?.notice ?? DEFAULT_BOOKING.notice, ahead: row?.ahead ?? DEFAULT_BOOKING.ahead, calendarId: row?.calendarId,
  };
}

const usedOn = (ctx: QueryCtx, ownerKey: string | null, day: string) => ctx.db.query("meetings")
  .withIndex("by_ownerKey_and_day", (q) => q.eq("ownerKey", ownerKey).eq("day", day)).take(MEETINGS_PER_DAY + 1);
const peersOf = (ctx: QueryCtx, meeting: Doc<"meetings">) => ctx.db.query("meetingPeers")
  .withIndex("by_meetingId", (q) => q.eq("meetingId", meeting._id)).take(MAX_PEERS * 3);

async function requireSlot(ctx: MutationCtx, ownerKey: string | null, day: string) {
  if ((await usedOn(ctx, ownerKey, day)).length >= MEETINGS_PER_DAY) {
    throw new ConvexError(`You can have ${MEETINGS_PER_DAY} meetings a day.`);
  }
}

export async function reserveMeeting(ctx: MutationCtx, ownerKey: string | null, code: string, title: string, startsAt: number) {
  const day = meetingDay(startsAt);
  await requireSlot(ctx, ownerKey, day);
  await ctx.db.insert("meetings", { ownerKey, code, title, startsAt, day, startedAt: null, joins: 0, createdAt: Date.now() });
}

/** Keeps a meeting in step with its calendar event. */
export async function moveMeeting(ctx: MutationCtx, ownerKey: string | null, code: string, title: string, startsAt: number) {
  const meeting = await byCode(ctx, code);
  if (!meeting || meeting.ownerKey !== ownerKey) return;
  if (meeting.startsAt !== startsAt) {
    if (meeting.startedAt !== null) throw new ConvexError("This meeting already happened, so it cannot be moved.");
    const day = meetingDay(startsAt);
    if (day !== meeting.day) await requireSlot(ctx, ownerKey, day);
    await ctx.db.patch(meeting._id, { startsAt, day, title });
  } else await ctx.db.patch(meeting._id, { title });
}

/** A meeting that never started frees its slot; one that did still counts. */
export async function dropMeeting(ctx: MutationCtx, ownerKey: string | null, code: string) {
  const meeting = await byCode(ctx, code);
  if (meeting && meeting.ownerKey === ownerKey && meeting.startedAt === null) await ctx.db.delete(meeting._id);
}

export const createInstant = mutation({
  args: { ...owner, code: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    await reserveMeeting(ctx, args.ownerKey, args.code, "instant meeting", Date.now());
  },
});

export const home = query({
  args: { ...owner, now: v.number() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const used = (await usedOn(ctx, args.ownerKey, meetingDay(args.now))).length;
    const rows = await ctx.db.query("meetings")
      .withIndex("by_ownerKey_and_startsAt", (q) => q.eq("ownerKey", args.ownerKey).gt("startsAt", args.now - 2 * MEETING_MS))
      .take(20);
    const recent = await ctx.db.query("meetings")
      .withIndex("by_ownerKey_and_startsAt", (q) => q.eq("ownerKey", args.ownerKey)).order("desc").take(40);
    const settings = await settingsOf(ctx, args.ownerKey);
    return {
      used: Math.min(used, MEETINGS_PER_DAY), limit: MEETINGS_PER_DAY, booking: settings?.booking ?? false, settings: bookingSettings(settings),
      past: recent.filter((meeting) => meeting.startedAt !== null && meetingState(meeting, args.now) === "ended").slice(0, 10)
        .map(({ code, title, startsAt, notes }) => ({ code, title, startsAt, hasNotes: !!notes })),
      meetings: rows.filter((meeting) => meetingState(meeting, args.now) !== "ended")
        .map(({ code, title, startsAt, startedAt }) => ({ code, title, startsAt, startedAt })),
    };
  },
});

export const info = query({
  args: { serverToken: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await byCode(ctx, args.code);
    return meeting && { title: meeting.title, startsAt: meeting.startsAt, startedAt: meeting.startedAt, ownerKey: meeting.ownerKey };
  },
});

export const join = mutation({
  args: { ...member, name: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await byCode(ctx, args.code);
    const now = Date.now();
    if (!meeting) throw new ConvexError("Meeting not found.");
    const state = meetingState(meeting, now);
    if (state !== "open") throw new ConvexError(state === "early" ? `You can join ${EARLY_JOIN_MS / 60_000} minutes before the start.` : "This meeting has ended.");
    if (meeting.joins >= MAX_JOINS) throw new ConvexError("This meeting has been joined too many times.");
    const peers = await peersOf(ctx, meeting);
    const present = peers.filter((peer) => now - peer.lastSeen < PEER_STALE_MS);
    for (const peer of peers) if (!present.includes(peer)) await ctx.db.delete(peer._id);
    if (present.length >= MAX_PEERS) throw new ConvexError(`This meeting is full (${MAX_PEERS} people).`);
    const startedAt = meeting.startedAt ?? now;
    if (meeting.startedAt === null) await ctx.scheduler.runAt(startedAt + MEETING_MS + 3 * 60_000, internal.meetings.cleanup, { meetingId: meeting._id });
    await ctx.db.patch(meeting._id, { startedAt, joins: meeting.joins + 1 });
    await ctx.db.insert("meetingPeers", { meetingId: meeting._id, peerId: args.peerId, secret: args.secret, name: args.name.trim().slice(0, 40) || "guest", lastSeen: now });
    return { title: meeting.title, endsAt: startedAt + MEETING_MS, now, notes: !meeting.notesOff, peers: present.map(({ peerId, name }) => ({ id: peerId, name })) };
  },
});

async function self(ctx: MutationCtx, args: { code: string; peerId: string; secret: string }) {
  const meeting = await byCode(ctx, args.code);
  if (!meeting) return null;
  const peers = await peersOf(ctx, meeting);
  const me = peers.find((peer) => peer.peerId === args.peerId && peer.secret === args.secret);
  return me ? { meeting, peers, me } : null;
}

/** One round trip both sends and collects the connection setup messages. */
export const sync = mutation({
  args: { ...member, send: v.array(v.object({ to: v.string(), data: v.string() })) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await self(ctx, args);
    const now = Date.now();
    if (!found || meetingState(found.meeting, now) !== "open") return null;
    const { meeting, peers, me } = found;
    // Writing on every poll would be wasteful; this is often enough to tell who is still there.
    if (now - me.lastSeen > PEER_STALE_MS / 3) await ctx.db.patch(me._id, { lastSeen: now });
    for (const message of args.send.slice(0, MAX_PEERS)) {
      if (message.data.length > 30_000 || !peers.some((peer) => peer.peerId === message.to)) continue;
      const waiting = await ctx.db.query("meetingSignals")
        .withIndex("by_meetingId_and_to", (q) => q.eq("meetingId", meeting._id).eq("to", message.to)).take(MAX_WAITING_SIGNALS);
      if (waiting.length < MAX_WAITING_SIGNALS) await ctx.db.insert("meetingSignals", { meetingId: meeting._id, to: message.to, from: me.peerId, data: message.data });
    }
    const signals = await ctx.db.query("meetingSignals")
      .withIndex("by_meetingId_and_to", (q) => q.eq("meetingId", meeting._id).eq("to", me.peerId)).take(MAX_WAITING_SIGNALS);
    for (const signal of signals) await ctx.db.delete(signal._id);
    return {
      signals: signals.map(({ from, data }) => ({ from, data })),
      notes: !meeting.notesOff,
      peers: peers.filter((peer) => peer.peerId !== me.peerId && now - peer.lastSeen < PEER_STALE_MS).map(({ peerId, name }) => ({ id: peerId, name })),
    };
  },
});

export const leave = mutation({
  args: member,
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await self(ctx, args);
    if (found) await ctx.db.delete(found.me._id);
  },
});

export const cleanup = internalMutation({
  args: { meetingId: v.id("meetings") },
  handler: async (ctx, args) => {
    const peers = await ctx.db.query("meetingPeers").withIndex("by_meetingId", (q) => q.eq("meetingId", args.meetingId)).take(100);
    const signals = await ctx.db.query("meetingSignals").withIndex("by_meetingId_and_to", (q) => q.eq("meetingId", args.meetingId)).take(500);
    for (const row of [...peers, ...signals]) await ctx.db.delete(row._id);
  },
});

async function owned(ctx: QueryCtx, ownerKey: string | null, code: string) {
  const meeting = await byCode(ctx, code);
  return meeting && meeting.ownerKey === ownerKey ? meeting : null;
}

/** Ends it for everyone: the next poll from each browser hangs up. */
export const end = mutation({
  args: { ...owner, code: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    if (!meeting) return false;
    if (meeting.endedAt === undefined) await ctx.db.patch(meeting._id, { endedAt: Date.now() });
    return true;
  },
});

export const setNotes = mutation({
  args: { ...owner, code: v.string(), on: v.boolean() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    if (!meeting) return false;
    await ctx.db.patch(meeting._id, { notesOff: !args.on });
    return true;
  },
});

/** A participant may still send their last audio slice or file for a short while after the end. */
async function participant(ctx: MutationCtx, args: { code: string; peerId: string; secret: string }) {
  const found = await self(ctx, args);
  if (!found || found.meeting.startedAt === null) return null;
  const closedAt = found.meeting.endedAt ?? found.meeting.startedAt + MEETING_MS;
  return Date.now() < closedAt + 2 * 60_000 ? found : null;
}

/** Confirms who is asking and counts what costs money against the meeting's cap. */
export const spend = mutation({
  args: { ...member, kind: v.union(v.literal("upload"), v.literal("ai"), v.literal("read")) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await participant(ctx, args);
    if (!found) throw new ConvexError("You are not in this meeting.");
    const { meeting } = found;
    if (args.kind === "upload") {
      if ((meeting.uploads ?? 0) >= CHAT_FILES_PER_MEETING) throw new ConvexError(`A meeting can hold ${CHAT_FILES_PER_MEETING} files.`);
      await ctx.db.patch(meeting._id, { uploads: (meeting.uploads ?? 0) + 1 });
    }
    if (args.kind === "ai") {
      if (meeting.notesOff || (meeting.aiCalls ?? 0) >= AI_CALLS_PER_MEETING) return null;
      await ctx.db.patch(meeting._id, { aiCalls: (meeting.aiCalls ?? 0) + 1 });
    }
    return { ownerKey: meeting.ownerKey, fileIds: meeting.fileIds ?? [] };
  },
});

const MAX_CHAT_ROWS = 500;

async function addMessage(ctx: MutationCtx, meetingId: Id<"meetings">, name: string, text: string, fileId?: Id<"attachments">) {
  const rows = await ctx.db.query("meetingChat").withIndex("by_meetingId", (q) => q.eq("meetingId", meetingId)).take(MAX_CHAT_ROWS);
  if (rows.length < MAX_CHAT_ROWS) await ctx.db.insert("meetingChat", { meetingId, name, text, ...(fileId ? { fileId } : {}) });
}

async function addTranscript(ctx: MutationCtx, meetingId: Id<"meetings">, name: string, text: string) {
  const lines = await ctx.db.query("meetingTranscript").withIndex("by_meetingId", (q) => q.eq("meetingId", meetingId)).take(400);
  if (lines.length < 400) await ctx.db.insert("meetingTranscript", { meetingId, name, text });
}

export const chat = mutation({
  args: { ...member, text: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await participant(ctx, args);
    const text = args.text.trim().slice(0, 500);
    if (!found || !text) return;
    await addMessage(ctx, found.meeting._id, found.me.name, text);
    // Typed words count towards the summary too, while it is on.
    if (!found.meeting.notesOff) await addTranscript(ctx, found.meeting._id, found.me.name, `(chat) ${text}`);
  },
});

export const addFile = mutation({
  args: { ...member, fileId: v.id("attachments") },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await participant(ctx, args);
    if (!found) throw new ConvexError("You are not in this meeting.");
    await ctx.db.patch(found.meeting._id, { fileIds: [...(found.meeting.fileIds ?? []), args.fileId] });
    await addMessage(ctx, found.meeting._id, found.me.name, "", args.fileId);
  },
});

export const addLine = mutation({
  args: { ...member, text: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const found = await participant(ctx, args);
    const text = args.text.trim().slice(0, 2_000);
    if (!found || !text || found.meeting.notesOff) return;
    await addTranscript(ctx, found.meeting._id, found.me.name, text);
  },
});

export const notesData = query({
  args: { ...owner, code: v.string(), now: v.number() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    if (!meeting) return null;
    const lines = meeting.notes ? [] : await ctx.db.query("meetingTranscript").withIndex("by_meetingId", (q) => q.eq("meetingId", meeting._id)).take(400);
    return { title: meeting.title, notes: meeting.notes ?? null, ended: meetingState(meeting, args.now) === "ended", lines: lines.map(({ name, text }) => `${name}: ${text}`) };
  },
});

export const saveNotes = mutation({
  args: { ...owner, code: v.string(), notes: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    if (!meeting) return;
    await ctx.db.patch(meeting._id, { notes: args.notes.slice(0, 8_000) });
  },
});

export const setBooking = mutation({
  args: {
    ...owner, on: v.optional(v.boolean()),
    settings: v.optional(v.object({
      timezone: v.string(), week: v.array(v.union(v.object({ from: v.number(), to: v.number() }), v.null())),
      gap: v.number(), notice: v.number(), ahead: v.number(), calendarId: v.optional(v.string()),
    })),
  },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const next: Partial<Doc<"meetingSettings">> = args.on === undefined ? {} : { booking: args.on };
    if (args.settings) {
      const { calendarId, ...value } = args.settings;
      const whole = (number: number, max: number) => Number.isFinite(number) && number >= 0 && number <= max;
      try { new Intl.DateTimeFormat("en-US", { timeZone: value.timezone }); } catch { throw new ConvexError("Unknown timezone."); }
      if (value.week.length !== 7 || value.week.some((day) => day && !(whole(day.from, 1440) && whole(day.to, 1440) && day.to > day.from))) throw new ConvexError("Each day needs an end after its start.");
      if (!whole(value.gap, 1440) || !whole(value.notice, 720) || !whole(value.ahead, MAX_BOOKING_DAYS) || value.ahead < 1) throw new ConvexError("Invalid booking settings.");
      const id = calendarId ? ctx.db.normalizeId("calendars", calendarId) : null;
      if (calendarId && (!id || (await ctx.db.get(id))?.ownerKey !== args.ownerKey)) throw new ConvexError("Calendar not found.");
      Object.assign(next, value, { calendarId: id ?? undefined });
    }
    const settings = await settingsOf(ctx, args.ownerKey);
    if (settings) await ctx.db.patch(settings._id, next);
    else await ctx.db.insert("meetingSettings", { ownerKey: args.ownerKey, booking: false, ...next });
  },
});

/** Which times are free. Only the times come back, never what fills the others. */
async function freeSlots(ctx: QueryCtx, ownerKey: string | null) {
  const row = await settingsOf(ctx, ownerKey);
  if (!row?.booking) return null;
  const settings = bookingSettings(row);
  const now = Date.now();
  const offered = bookingSlots(settings, now);
  if (!offered.length) return [];
  const gap = settings.gap * 60_000;
  const [first, last] = [offered[0] - gap, offered[offered.length - 1] + MEETING_MS + gap];
  const events = await ctx.db.query("calendarEvents").withIndex("by_ownerKey_and_start", (q) => q.eq("ownerKey", ownerKey).lt("start", last)).order("desc").take(1000);
  const todos = await ctx.db.query("todos").withIndex("by_ownerKey_and_createdAt", (q) => q.eq("ownerKey", ownerKey)).order("desc").take(500);
  const busy = [
    ...events.filter((event) => !event.allDay).flatMap((event) => occurrences(event, first, last)),
    ...todos.flatMap((todo) => todo.status === "open" && todo.timeBlockStart ? [{ start: todo.timeBlockStart, end: todo.timeBlockStart + (todo.estimatedHours ?? 1) * 3_600_000 }] : []),
  ];
  const meetings = await ctx.db.query("meetings").withIndex("by_ownerKey_and_startsAt", (q) => q.eq("ownerKey", ownerKey).gt("startsAt", now - MEETING_MS)).take(50);
  if (meetings.filter((meeting) => meeting.startedAt === null).length >= 10) return [];
  const perDay = new Map<string, number>();
  for (const day of new Set(offered.map(meetingDay))) perDay.set(day, (await usedOn(ctx, ownerKey, day)).length);
  return offered.filter((start) => perDay.get(meetingDay(start))! < MEETINGS_PER_DAY
    && !busy.some((range) => range.start < start + MEETING_MS + gap && range.end > start - gap));
}

export const openSlots = query({
  args: { serverToken: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    return freeSlots(ctx, args.ownerKey);
  },
});

export const book = mutation({
  args: { serverToken: v.string(), ownerKey: v.string(), code: v.string(), name: v.string(), topic: v.string(), start: v.number() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    if (!(await freeSlots(ctx, args.ownerKey))?.includes(args.start)) throw new ConvexError("That time is no longer free.");
    const name = args.name.trim().slice(0, 40);
    if (!name) throw new ConvexError("Your name is required.");
    const title = `meeting with ${name}`;
    const now = Date.now();
    await reserveMeeting(ctx, args.ownerKey, args.code, title, args.start);
    const calendars = await ctx.db.query("calendars").withIndex("by_ownerKey_and_createdAt", (q) => q.eq("ownerKey", args.ownerKey)).take(1);
    const chosen = (await settingsOf(ctx, args.ownerKey))?.calendarId;
    const calendarId = (chosen && await ctx.db.get(chosen) ? chosen : undefined) ?? calendars[0]?._id ?? await ctx.db.insert("calendars", { ownerKey: args.ownerKey, name: "personal", color: "g1", shareToken: null, createdAt: now });
    await ctx.db.insert("calendarEvents", {
      calendarId, ownerKey: args.ownerKey, title, notes: args.topic.trim().slice(0, 500) || null, start: args.start, end: args.start + MEETING_MS,
      allDay: false, recurrence: "none", fileIds: [], todoIds: [], meetingCode: args.code, createdAt: now, updatedAt: now,
    });
  },
});

export const addRecording = mutation({
  args: { ...owner, code: v.string(), fileId: v.id("attachments") },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    const file = await ctx.db.get(args.fileId);
    if (!meeting || file?.ownerKey !== args.ownerKey || !file.contentType.startsWith("video/")) return false;
    const ids = meeting.recordingIds ?? [];
    if (!ids.includes(file._id) && ids.length < 20) await ctx.db.patch(meeting._id, { recordingIds: [...ids, file._id] });
    return true;
  },
});

/** Everything kept about one meeting, for its owner. */
export const history = query({
  args: { ...owner, code: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const meeting = await owned(ctx, args.ownerKey, args.code);
    if (!meeting) return null;
    // A file the owner has since deleted is left out.
    const stored = async (id: Id<"attachments">) => {
      const file = await ctx.db.get(id);
      return file?.status === "uploaded" && file.ownerKey === args.ownerKey ? { id: file._id, type: file.contentType } : null;
    };
    const [lines, messages, recordings] = await Promise.all([
      ctx.db.query("meetingTranscript").withIndex("by_meetingId", (q) => q.eq("meetingId", meeting._id)).take(400),
      ctx.db.query("meetingChat").withIndex("by_meetingId", (q) => q.eq("meetingId", meeting._id)).take(MAX_CHAT_ROWS),
      Promise.all((meeting.recordingIds ?? []).map(stored)),
    ]);
    return {
      title: meeting.title, startsAt: meeting.startsAt,
      recordings: recordings.filter((file) => file !== null),
      chat: await Promise.all(messages.map(async ({ name, text, fileId, _creationTime }) => ({ name, text, at: _creationTime, file: fileId ? await stored(fileId) : null }))),
      transcript: lines.filter((line) => !line.text.startsWith("(chat) ")).map(({ name, text, _creationTime }) => ({ name, text, at: _creationTime })),
    };
  },
});
