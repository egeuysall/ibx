import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { requireServerToken } from "./serverAuth";
import { MEETING_MS } from "../src/lib/meet";
import { dropMeeting, moveMeeting, reserveMeeting } from "./meetings";

const owner = { serverToken: v.string(), ownerKey: v.union(v.string(), v.null()) };
const fields = schema.tables.calendarEvents.validator.fields;
const input = {
  title: fields.title, notes: fields.notes, start: fields.start, end: fields.end, allDay: fields.allDay,
  calendarId: fields.calendarId, recurrence: fields.recurrence, fileIds: fields.fileIds, todoIds: fields.todoIds,
};
const MAX_REFERENCES = 20;
const MAX_SPAN_MS = 32 * 24 * 60 * 60 * 1000;

/** A meeting is always one 15 minute slot. */
const asMeeting = <T extends { start: number }>(event: T) => ({ ...event, end: event.start + MEETING_MS, allDay: false, recurrence: "none" as const });

type Input = { calendarId: Id<"calendars">; title: string; notes: string | null; start: number; end: number; fileIds: Id<"attachments">[]; todoIds: Id<"todos">[] };

async function checked<T extends Input>(ctx: MutationCtx, ownerKey: string | null, event: T): Promise<T> {
  const title = event.title.trim().slice(0, 140);
  if (!title) throw new ConvexError("Title is required.");
  if (!Number.isFinite(event.start) || !Number.isFinite(event.end) || event.start <= 0
    || event.end <= event.start || event.end - event.start > MAX_SPAN_MS) throw new ConvexError("End must be after start.");
  if (event.fileIds.length > MAX_REFERENCES || event.todoIds.length > MAX_REFERENCES) throw new ConvexError("Too many references.");
  const calendar = await ctx.db.get(event.calendarId);
  if (!calendar || calendar.ownerKey !== ownerKey) throw new ConvexError("Calendar not found.");
  // A reference to another owner's file or todo is refused, not silently kept.
  for (const id of [...event.fileIds, ...event.todoIds]) {
    const row = await ctx.db.get(id);
    if (!row || (row.ownerKey ?? null) !== ownerKey) throw new ConvexError("Referenced item not found.");
  }
  return { ...event, title, notes: event.notes?.trim().slice(0, 4000) || null };
}

export const list = query({
  args: { ...owner, before: v.number() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    // Every series that began before the range can still recur inside it, so only the end is bounded.
    return ctx.db.query("calendarEvents")
      .withIndex("by_ownerKey_and_start", (q) => q.eq("ownerKey", args.ownerKey).lt("start", args.before))
      .order("desc").take(1000);
  },
});

export const create = mutation({
  args: { ...owner, ...input, meetingCode: v.optional(v.string()) },
  handler: async (ctx, { serverToken, ownerKey, meetingCode, ...event }) => {
    requireServerToken(serverToken);
    const now = Date.now();
    const checkedEvent = await checked(ctx, ownerKey, meetingCode ? asMeeting(event) : event);
    if (meetingCode) await reserveMeeting(ctx, ownerKey, meetingCode, checkedEvent.title, checkedEvent.start);
    return ctx.db.insert("calendarEvents", { ...checkedEvent, ...(meetingCode ? { meetingCode } : {}), ownerKey, createdAt: now, updatedAt: now });
  },
});

export const update = mutation({
  args: { ...owner, id: v.string(), ...input },
  handler: async (ctx, { serverToken, ownerKey, id, ...event }) => {
    requireServerToken(serverToken);
    const eventId = ctx.db.normalizeId("calendarEvents", id);
    const existing = eventId && await ctx.db.get(eventId);
    if (!existing || existing.ownerKey !== ownerKey) return false;
    const next = await checked(ctx, ownerKey, existing.meetingCode ? asMeeting(event) : event);
    if (existing.meetingCode) await moveMeeting(ctx, ownerKey, existing.meetingCode, next.title, next.start);
    await ctx.db.patch(existing._id, { ...next, updatedAt: Date.now() });
    return true;
  },
});

/** A public link to one event. Turning it off and on again makes a new link. */
export const share = mutation({
  args: { ...owner, id: v.string(), token: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const eventId = ctx.db.normalizeId("calendarEvents", args.id);
    const event = eventId && await ctx.db.get(eventId);
    if (!event || event.ownerKey !== args.ownerKey) return null;
    const token = args.token && (event.shareToken ?? args.token);
    await ctx.db.patch(event._id, { shareToken: token ?? undefined });
    return { token, title: event.title };
  },
});

export const getShared = query({
  args: { serverToken: v.string(), shareToken: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const event = args.shareToken ? await ctx.db.query("calendarEvents").withIndex("by_shareToken", (q) => q.eq("shareToken", args.shareToken)).unique() : null;
    if (!event) return null;
    const { title, start, end, allDay, recurrence, meetingCode, ownerKey } = event;
    return { title, start, end, allDay, recurrence, meetingCode: meetingCode ?? null, ownerKey };
  },
});

export const remove = mutation({
  args: { ...owner, id: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const eventId = ctx.db.normalizeId("calendarEvents", args.id);
    const existing = eventId && await ctx.db.get(eventId);
    if (!existing || existing.ownerKey !== args.ownerKey) return false;
    if (existing.meetingCode) await dropMeeting(ctx, args.ownerKey, existing.meetingCode);
    await ctx.db.delete(existing._id);
    return true;
  },
});
