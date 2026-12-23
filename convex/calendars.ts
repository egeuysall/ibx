import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import schema from "./schema";
import type { Doc } from "./_generated/dataModel";
import { requireServerToken } from "./serverAuth";
import { slugify } from "../src/lib/share-links";

const owner = { serverToken: v.string(), ownerKey: v.union(v.string(), v.null()) };
const color = schema.tables.calendars.validator.fields.color;

const owned = (ctx: QueryCtx, ownerKey: string | null) => ctx.db.query("calendars")
  .withIndex("by_ownerKey_and_createdAt", (q) => q.eq("ownerKey", ownerKey)).take(50);

async function ownedOne(ctx: QueryCtx, ownerKey: string | null, id: string) {
  const calendarId = ctx.db.normalizeId("calendars", id);
  const calendar = calendarId && await ctx.db.get(calendarId);
  return calendar && calendar.ownerKey === ownerKey ? calendar : null;
}

const cleanName = (name: string) => {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) throw new ConvexError("Name is required.");
  return trimmed;
};

/** A shared calendar is addressed by its name, so names stay distinct. */
async function freeName(ctx: QueryCtx, ownerKey: string | null, name: string, self?: string) {
  const next = cleanName(name);
  if ((await owned(ctx, ownerKey)).some((other) => other._id !== self && slugify(other.name) === slugify(next))) throw new ConvexError("You already have a calendar with that name.");
  return next;
}

export const list = query({
  args: owner,
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    return owned(ctx, args.ownerKey);
  },
});

/** Every owner has at least one calendar to put events in. */
export const ensureDefault = mutation({
  args: owner,
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    if ((await owned(ctx, args.ownerKey)).length === 0) {
      await ctx.db.insert("calendars", { ownerKey: args.ownerKey, name: "personal", color: "g1", shareToken: null, createdAt: Date.now() });
    }
    return owned(ctx, args.ownerKey);
  },
});

export const create = mutation({
  args: { ...owner, name: v.string(), color },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    if ((await owned(ctx, args.ownerKey)).length >= 50) throw new ConvexError("Too many calendars.");
    return ctx.db.insert("calendars", { ownerKey: args.ownerKey, name: await freeName(ctx, args.ownerKey, args.name), color: args.color, shareToken: null, createdAt: Date.now() });
  },
});

export const update = mutation({
  args: { ...owner, id: v.string(), name: v.optional(v.string()), color: v.optional(color), shareToken: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const calendar = await ownedOne(ctx, args.ownerKey, args.id);
    if (!calendar) return false;
    await ctx.db.patch(calendar._id, {
      ...(args.name !== undefined ? { name: await freeName(ctx, args.ownerKey, args.name, calendar._id) } : {}),
      ...(args.color !== undefined ? { color: args.color } : {}),
      // Sharing an already shared calendar keeps the link people have.
      ...(args.shareToken !== undefined ? { shareToken: args.shareToken && (calendar.shareToken ?? args.shareToken) } : {}),
    });
    return true;
  },
});

/** Deletes a calendar and moves its events to another one, so nothing is lost with it. */
export const remove = mutation({
  args: { ...owner, id: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const calendar = await ownedOne(ctx, args.ownerKey, args.id);
    if (!calendar) return false;
    const next = (await owned(ctx, args.ownerKey)).find((other) => other._id !== calendar._id);
    if (!next) throw new ConvexError("Keep at least one calendar.");
    const events = await ctx.db.query("calendarEvents").withIndex("by_calendarId_and_start", (q) => q.eq("calendarId", calendar._id)).take(2000);
    if (events.length === 2000) throw new ConvexError("This calendar has too many events to move at once.");
    for (const event of events) await ctx.db.patch(event._id, { calendarId: next._id });
    await ctx.db.delete(calendar._id);
    return true;
  },
});

/** What a public link shows: names and times, never notes, references or the owner. */
async function publicView(ctx: QueryCtx, calendar: Doc<"calendars">) {
  const events = await ctx.db.query("calendarEvents").withIndex("by_calendarId_and_start", (q) => q.eq("calendarId", calendar._id)).order("desc").take(1000);
  return {
    name: calendar.name, color: calendar.color, token: calendar.shareToken!, ownerKey: calendar.ownerKey,
    events: events.map(({ _id, title, start, end, allDay, recurrence }) => ({ id: _id, title, start, end, allDay, recurrence })),
  };
}

export const getShared = query({
  args: { serverToken: v.string(), shareToken: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    if (!args.shareToken) return null;
    const calendar = await ctx.db.query("calendars").withIndex("by_shareToken", (q) => q.eq("shareToken", args.shareToken)).unique();
    return calendar ? publicView(ctx, calendar) : null;
  },
});

/** Only a calendar whose sharing is on can be found by name. */
export const getSharedByName = query({
  args: { serverToken: v.string(), ownerKey: v.string(), slug: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const calendar = (await owned(ctx, args.ownerKey)).find((item) => item.shareToken && slugify(item.name) === args.slug);
    return calendar ? publicView(ctx, calendar) : null;
  },
});
