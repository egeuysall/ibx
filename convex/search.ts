import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireServerToken } from "./serverAuth";
import { matches, MAX_INDEXED_CHARS, searchWords, snippet, type SearchResult } from "../src/lib/search";

const owner = { serverToken: v.string(), ownerKey: v.union(v.string(), v.null()) };
const args = { ...owner, query: v.string() };
const LIMIT = 8;

export const todos = query({
  args,
  handler: async (ctx, a): Promise<SearchResult[]> => {
    requireServerToken(a.serverToken);
    const words = searchWords(a.query);
    const rows = await ctx.db.query("todos").withIndex("by_ownerKey_and_createdAt", (q) => q.eq("ownerKey", a.ownerKey)).order("desc").take(1000);
    return rows.filter((todo) => !todo.deletedAt && matches(words, todo.title, todo.notes)).slice(0, LIMIT)
      .map((todo) => ({ kind: "todo", id: todo._id, title: todo.title, snippet: snippet(words, todo.notes), href: `/app/todos/task--${todo._id}`, date: todo.createdAt }));
  },
});

export const events = query({
  args,
  handler: async (ctx, a): Promise<SearchResult[]> => {
    requireServerToken(a.serverToken);
    const words = searchWords(a.query);
    const rows = await ctx.db.query("calendarEvents").withIndex("by_ownerKey_and_start", (q) => q.eq("ownerKey", a.ownerKey)).order("desc").take(1000);
    return rows.filter((event) => matches(words, event.title, event.notes)).slice(0, LIMIT)
      .map((event) => ({ kind: "event", id: event._id, title: event.title, snippet: snippet(words, event.notes), href: `/calendar?date=${event.start}`, date: event.start }));
  },
});

export const meetings = query({
  args,
  handler: async (ctx, a): Promise<SearchResult[]> => {
    requireServerToken(a.serverToken);
    const words = searchWords(a.query);
    const rows = await ctx.db.query("meetings").withIndex("by_ownerKey_and_startsAt", (q) => q.eq("ownerKey", a.ownerKey)).order("desc").take(200);
    return rows.filter((meeting) => meeting.notes && matches(words, meeting.title, meeting.notes)).slice(0, LIMIT)
      .map((meeting) => ({ kind: "meeting", id: meeting._id, title: meeting.title, snippet: snippet(words, meeting.notes), href: `/meet?summary=${meeting.code}`, date: meeting.startsAt }));
  },
});

const visible = (file: Doc<"attachments"> | null, ownerKey: string | null): file is Doc<"attachments"> =>
  !!file && file.ownerKey === ownerKey && file.status === "uploaded" && !(file.expiresAt && file.expiresAt < Date.now());

const uploaded = (ctx: QueryCtx, ownerKey: string | null) => ctx.db.query("attachments")
  .withIndex("by_ownerKey_and_status_and_createdAt", (q) => q.eq("ownerKey", ownerKey).eq("status", "uploaded")).order("desc").take(2000);

export const files = query({
  args,
  handler: async (ctx, a): Promise<SearchResult[]> => {
    requireServerToken(a.serverToken);
    const words = searchWords(a.query);
    if (!words.length) return [];
    const result = (file: Doc<"attachments">, text = ""): SearchResult =>
      ({ kind: "file", id: file._id, title: file.fileName, snippet: snippet(words, text), href: `/api/attachments/${file._id}/file`, date: file.createdAt });
    const found = new Map<string, SearchResult>();
    for (const file of await uploaded(ctx, a.ownerKey)) {
      if (found.size < LIMIT && visible(file, a.ownerKey) && matches(words, file.fileName)) found.set(file._id, result(file));
    }
    const hits = await ctx.db.query("fileTexts").withSearchIndex("search_text", (q) => q.search("text", words.join(" ")).eq("ownerKey", a.ownerKey)).take(20);
    for (const hit of hits) {
      const file = await ctx.db.get(hit.attachmentId);
      // The index matches any word; only rows holding all of them are shown.
      if (found.size < LIMIT * 2 && visible(file, a.ownerKey) && matches(words, file.fileName, hit.text)) found.set(file._id, result(file, hit.text));
    }
    return [...found.values()];
  },
});

export const unread = query({
  args: { ...owner, limit: v.number() },
  handler: async (ctx, a) => {
    requireServerToken(a.serverToken);
    const rows = (await uploaded(ctx, a.ownerKey)).filter((file) => visible(file, a.ownerKey) && file.textKey !== (file.r2Key ?? file.storageId ?? ""));
    return { files: rows.slice(0, a.limit), remaining: rows.length };
  },
});

export const saveText = mutation({
  args: { ...owner, attachmentId: v.id("attachments"), key: v.string(), text: v.string() },
  handler: async (ctx, a) => {
    requireServerToken(a.serverToken);
    const file = await ctx.db.get(a.attachmentId);
    if (!visible(file, a.ownerKey)) return;
    const old = await ctx.db.query("fileTexts").withIndex("by_attachmentId", (q) => q.eq("attachmentId", file._id)).unique();
    if (old) await ctx.db.delete(old._id);
    if (a.text.trim()) await ctx.db.insert("fileTexts", { ownerKey: a.ownerKey, attachmentId: file._id, text: a.text.slice(0, MAX_INDEXED_CHARS) });
    await ctx.db.patch(file._id, { textKey: a.key });
  },
});
