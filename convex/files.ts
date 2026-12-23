import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { buildFolderPaths, folderSlug } from "../src/lib/file-folders";
import { isPublicFile } from "../src/lib/file-visibility";
import { isAllowedAttachmentSize } from "../src/lib/attachment-policy";
import { requireServerToken } from "./serverAuth";
import { reserveFileName } from "./attachments";

const owner = { serverToken: v.string(), ownerKey: v.union(v.string(), v.null()) };
const owns = (row: { ownerKey?: string | null }, ownerKey: string | null) => (row.ownerKey ?? null) === ownerKey;

async function ownedFile(ctx: MutationCtx, ownerKey: string | null, id: Id<"attachments">, status: "uploaded" | "pendingDelete") {
  const file = await ctx.db.get(id);
  return file && owns(file, ownerKey) && file.status === status ? file : null;
}

async function ownerFolders(ctx: MutationCtx, ownerKey: string | null) {
  return ctx.db.query("fileFolders").withIndex("by_ownerKey_and_name", (q) => q.eq("ownerKey", ownerKey)).take(200);
}

export const listTrash = query({
  args: owner,
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    return ctx.db.query("attachments")
      .withIndex("by_ownerKey_and_status_and_createdAt", (q) => q.eq("ownerKey", args.ownerKey).eq("status", "pendingDelete"))
      .order("desc").take(500);
  },
});

export const restoreFile = mutation({
  args: { ...owner, attachmentId: v.id("attachments") },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const file = await ownedFile(ctx, args.ownerKey, args.attachmentId, "pendingDelete");
    if (!file) return false;
    // The folder may have been deleted since; the file then comes back at the top level.
    const folder = file.folderId ? await ctx.db.get(file.folderId) : null;
    const folderId = folder ? folder._id : null;
    // Restoring a replaced version next to its successor needs its own name.
    const taken = (await ctx.db.query("attachments")
      .withIndex("by_ownerKey_and_fileName_and_createdAt", (q) => q.eq("ownerKey", args.ownerKey).eq("fileName", file.fileName))
      .take(100)).some((other) => other._id !== file._id && other.status === "uploaded" && (other.folderId ?? null) === folderId);
    const fileName = taken ? await reserveFileName(ctx, args.ownerKey, file.fileName, folderId ?? undefined, file._id) : file.fileName;
    await ctx.db.patch(file._id, { status: "uploaded", deletedAt: null, folderId, fileName, updatedAt: Date.now() });
    return true;
  },
});

/** Marks a trashed record as gone for good. The caller removes the stored bytes first. */
export const purgeFile = mutation({
  args: { ...owner, attachmentId: v.id("attachments") },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const file = await ownedFile(ctx, args.ownerKey, args.attachmentId, "pendingDelete");
    if (!file) return false;
    if (file.storageId) await ctx.storage.delete(file.storageId);
    // Its readable text goes with it.
    const text = await ctx.db.query("fileTexts").withIndex("by_attachmentId", (q) => q.eq("attachmentId", file._id)).unique();
    if (text) await ctx.db.delete(text._id);
    await ctx.db.patch(file._id, { status: "deleted", storageId: undefined, updatedAt: Date.now() });
    return true;
  },
});

/** New bytes under the same id and name, so every link keeps working. The old version goes to trash. */
export const replaceContent = mutation({
  args: { ...owner, attachmentId: v.id("attachments"), r2Key: v.string(), contentType: v.string(), size: v.number() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const file = await ownedFile(ctx, args.ownerKey, args.attachmentId, "uploaded");
    if (!file) throw new Error("File not found.");
    if (file.r2Key === args.r2Key) return { id: file._id, fileName: file.fileName };
    if (args.contentType !== file.contentType) throw new Error("Replace a file with one of the same type.");
    if (!isAllowedAttachmentSize(args.size, file.parentKind)) throw new Error("Attachment exceeds its upload size limit.");
    const now = Date.now();
    const { _id, _creationTime, ...previous } = file;
    await ctx.db.insert("attachments", { ...previous, status: "pendingDelete", deletedAt: now, updatedAt: now });
    await ctx.db.patch(file._id, { r2Key: args.r2Key, storageId: undefined, storageProvider: "r2", size: args.size, updatedAt: now });
    return { id: file._id, fileName: file.fileName };
  },
});

export const setExpiry = mutation({
  args: { ...owner, attachmentId: v.id("attachments"), expiresAt: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const file = await ownedFile(ctx, args.ownerKey, args.attachmentId, "uploaded");
    if (!file) return false;
    if (args.expiresAt === null) {
      await ctx.db.patch(file._id, { expiresAt: undefined });
      return true;
    }
    if (!file.r2Key || !isPublicFile(file)) throw new Error("Only public files can have an expiry.");
    if (args.expiresAt <= Date.now()) throw new Error("Choose a time in the future.");
    await ctx.db.patch(file._id, { expiresAt: args.expiresAt });
    await ctx.scheduler.runAt(args.expiresAt, internal.files.expire, { attachmentId: file._id, expiresAt: args.expiresAt });
    return true;
  },
});

export const expire = internalMutation({
  args: { attachmentId: v.id("attachments"), expiresAt: v.number() },
  handler: async (ctx, args) => {
    const file = await ctx.db.get(args.attachmentId);
    // A changed or cleared expiry leaves the older timer with nothing to do.
    if (!file || file.expiresAt !== args.expiresAt) return null;
    if (file.storageId) await ctx.storage.delete(file.storageId);
    await ctx.db.patch(file._id, { visibility: "private", storageId: undefined, expiresAt: undefined });
    return null;
  },
});

export const moveFolder = mutation({
  args: { ...owner, folderId: v.id("fileFolders"), parentFolderId: v.union(v.id("fileFolders"), v.null()) },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const folders = await ownerFolders(ctx, args.ownerKey);
    const folder = folders.find((item) => item._id === args.folderId);
    if (!folder || (args.parentFolderId && !folders.some((item) => item._id === args.parentFolderId))) return false;
    const byId = new Map(folders.map((item) => [item._id, item]));
    for (let at = args.parentFolderId; at; at = byId.get(at)?.parentFolderId ?? null) {
      if (at === folder._id) throw new Error("A folder cannot be moved into itself.");
    }
    const siblings = folders.filter((item) => item._id !== folder._id && (item.parentFolderId ?? null) === args.parentFolderId);
    if (siblings.some((item) => item.name.toLowerCase() === folder.name.toLowerCase())) {
      throw new Error("A folder with that name already exists there.");
    }
    const base = folderSlug(folder.name);
    let slug = base;
    for (let suffix = 2; siblings.some((item) => (item.slug || folderSlug(item.name)) === slug); suffix += 1) slug = `${base}-${suffix}`;
    const moved = folders.map((item) => ({
      id: item._id, name: item.name, slug: item._id === folder._id ? slug : item.slug,
      parentFolderId: item._id === folder._id ? args.parentFolderId : item.parentFolderId ?? null,
    }));
    if (buildFolderPaths(moved).size !== moved.length) throw new Error("Folders can be nested up to 20 levels.");
    await ctx.db.patch(folder._id, { parentFolderId: args.parentFolderId, slug });
    return true;
  },
});

export const setFolderShared = mutation({
  args: { ...owner, folderId: v.id("fileFolders"), shared: v.boolean() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const folder = await ctx.db.get(args.folderId);
    if (!folder || !owns(folder, args.ownerKey)) return false;
    await ctx.db.patch(folder._id, { shared: args.shared });
    return true;
  },
});

/** A shared folder lists only the files that are already public. */
export const getSharedFolder = query({
  args: { serverToken: v.string(), folderId: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const folderId = ctx.db.normalizeId("fileFolders", args.folderId);
    const folder = folderId ? await ctx.db.get(folderId) : null;
    if (!folder?.shared) return null;
    const files = await ctx.db.query("attachments")
      .withIndex("by_ownerKey_and_folderId_and_status", (q) =>
        q.eq("ownerKey", folder.ownerKey ?? null).eq("folderId", folder._id).eq("status", "uploaded"),
      ).take(500);
    return {
      name: folder.name,
      files: files.filter(isPublicFile).map((file: Doc<"attachments">) => ({
        id: file._id, fileName: file.fileName, contentType: file.contentType, size: file.size,
      })).sort((a, b) => a.fileName.localeCompare(b.fileName)),
    };
  },
});

export const getPublicById = query({
  args: { serverToken: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const id = ctx.db.normalizeId("attachments", args.id);
    const file = id ? await ctx.db.get(id) : null;
    return file && file.status === "uploaded" && isPublicFile(file) ? file : null;
  },
});

export const recordView = mutation({
  args: { serverToken: v.string(), attachmentId: v.id("attachments") },
  handler: async (ctx, args) => {
    requireServerToken(args.serverToken);
    const row = await ctx.db.query("fileViews")
      .withIndex("by_attachmentId", (q) => q.eq("attachmentId", args.attachmentId)).unique();
    if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
    else await ctx.db.insert("fileViews", { attachmentId: args.attachmentId, count: 1 });
    return null;
  },
});
