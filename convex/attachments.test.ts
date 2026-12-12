// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";

const modules = import.meta.glob("./**/*.ts");
const auth = { serverToken: "test-storage-secret-at-least-32-characters", ownerKey: "owner-a" };
const upload = {
  ...auth,
  parentKind: "file" as const,
  parentId: "library",
  fileName: "Report.pdf",
  contentType: "application/pdf",
  size: 100,
  r2Key: "objects/report-1",
};

beforeEach(() => {
  vi.stubEnv("IBX_CONVEX_SERVER_SECRET", auth.serverToken);
});
afterEach(() => vi.unstubAllEnvs());

describe("attachment privacy", () => {
  it("fails closed with a bad token or missing configuration", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.attachments.limits, {} as never)).rejects.toThrow();
    await expect(t.mutation(api.attachments.createR2Attachment, {
      ...upload, serverToken: "wrong",
    })).rejects.toThrow("Unauthorized");
    await expect(t.query(api.attachments.listAllAttachments, {
      ...auth, serverToken: "wrong",
    })).rejects.toThrow("Unauthorized");
    await expect(t.query(api.attachments.listAllForMigration, {
      serverToken: "wrong", paginationOpts: { numItems: 1, cursor: null },
    })).rejects.toThrow("Unauthorized");
    expect(await t.query(api.attachments.limits, { serverToken: auth.serverToken })).toHaveProperty("maxBytes");
    vi.stubEnv("IBX_CONVEX_SERVER_SECRET", "");
    await expect(t.query(api.attachments.listPublicFiles, auth)).rejects.toThrow();
    await expect(t.mutation(api.attachments.generateUploadUrl, auth)).rejects.toThrow();
    await expect(t.query(api.attachments.limits, { serverToken: auth.serverToken })).rejects.toThrow();
  });

  it("validates Convex blob metadata and keeps new legacy-API uploads private", async () => {
    const t = convexTest(schema, modules);
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["verified bytes"], { type: "text/plain" })),
    );
    const args = {
      ...auth, parentKind: "file" as const, parentId: "library", storageId,
      fileName: "Legacy.txt", contentType: "text/html", size: 999,
    };
    const result = await t.mutation(api.attachments.createAttachment, args);
    expect(await t.query(api.attachments.getAttachmentDetails, {
      ...auth, attachmentId: result.id,
    })).toMatchObject({ visibility: "private", storageProvider: "convex", size: 14, contentType: "text/plain" });
    expect(await t.query(api.attachments.getAttachmentUrlByOwnerAndFileName, {
      ...auth, fileName: result.fileName,
    })).toBeNull();
    await expect(t.mutation(api.attachments.createAttachment, {
      ...args, ownerKey: "owner-b",
    })).rejects.toThrow("already attached");
  });

  it("defaults standalone uploads private, isolates owners and publishes only by opt-in", async () => {
    const t = convexTest(schema, modules);
    const created = await t.mutation(api.attachments.createR2Attachment, upload);
    const idArgs = { ...auth, attachmentId: created.id };
    expect(await t.query(api.attachments.getAttachmentDetails, idArgs)).toMatchObject({
      storageProvider: "r2", r2Key: upload.r2Key, visibility: "private",
    });
    expect(await t.query(api.attachments.getAttachmentUrl, idArgs)).toBeNull();
    expect(await t.query(api.attachments.getAttachmentDetails, {
      ...idArgs, ownerKey: "owner-b",
    })).toBeNull();
    expect(await t.mutation(api.attachments.updateVisibility, {
      ...idArgs, ownerKey: "owner-b", visibility: "public",
    })).toBe(false);
    expect(await t.query(api.attachments.getPublicAttachment, {
      ...auth, fileName: created.fileName,
    })).toBeNull();
    expect(await t.query(api.attachments.listPublicFiles, auth)).toEqual({ files: [] });
    expect(await t.mutation(api.attachments.updateVisibility, {
      ...idArgs, visibility: "public",
    })).toBe(true);
    expect(await t.query(api.attachments.getPublicAttachment, {
      ...auth, fileName: created.fileName,
    })).toMatchObject({ _id: created.id });
    const { files } = await t.query(api.attachments.listPublicFiles, auth);
    expect(files).toHaveLength(1);
    expect(files[0]).not.toHaveProperty("ownerKey");
    expect(files[0]).not.toHaveProperty("r2Key");
    const createdPublic = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, fileName: "explicit-public.png", contentType: "image/png", r2Key: "objects/explicit-public", visibility: "public",
    });
    expect(await t.query(api.attachments.getAttachmentDetails, { ...auth, attachmentId: createdPublic.id }))
      .toMatchObject({ visibility: "public", fileName: "explicit-public.png" });
  });

  it("makes R2 completion idempotent and reserves even deleted filenames and keys", async () => {
    const t = convexTest(schema, modules);
    const created = await t.mutation(api.attachments.createR2Attachment, upload);
    expect(await t.mutation(api.attachments.createR2Attachment, upload)).toEqual(created);
    await expect(t.mutation(api.attachments.createR2Attachment, {
      ...upload, ownerKey: "owner-b",
    })).rejects.toThrow("already attached");
    const second = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, r2Key: "objects/report-2",
    });
    expect(second.fileName).toBe("report-2.pdf");
    expect(await t.mutation(api.attachments.deleteAttachment, {
      ...auth, attachmentId: created.id,
    })).toBe(true);
    await expect(t.mutation(api.attachments.createR2Attachment, upload)).rejects.toThrow("already attached");
    const third = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, r2Key: "objects/report-3",
    });
    expect(third.fileName).toBe("report-3.pdf");
    expect(await t.mutation(api.attachments.updateVisibility, {
      ...auth, attachmentId: created.id, visibility: "public",
    })).toBe(false);
  });

  it("creates nested owner-scoped folders and moves any attachment", async () => {
    const t = convexTest(schema, modules);
    const file = await t.mutation(api.attachments.createR2Attachment, upload);
    const folderId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "  Projects  " });
    const nestedId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Songs", parentFolderId: folderId });
    const todoId = await t.run(async (ctx) => {
      const thoughtId = await ctx.db.insert("thoughts", {
        ownerKey: auth.ownerKey, externalId: "thought-1", rawText: "task", createdAt: 1,
        status: "done", synced: true, aiRunId: null,
      });
      return await ctx.db.insert("todos", {
        ownerKey: auth.ownerKey, thoughtId, title: "task", notes: null, status: "open", createdAt: 1,
      });
    });
    const todoFile = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, parentKind: "todo", parentId: todoId, folderId: nestedId, fileName: "todo.pdf", r2Key: "objects/todo",
    });
    expect(await t.query(api.attachments.getAttachmentDetails, { ...auth, attachmentId: todoFile.id })).toMatchObject({ folderId: nestedId });

    expect(await t.query(api.attachments.listFileFolders, auth)).toEqual(expect.arrayContaining([
      expect.objectContaining({ _id: folderId, name: "Projects" }),
      expect.objectContaining({ _id: nestedId, name: "Songs", parentFolderId: folderId }),
    ]));
    expect(await t.query(api.attachments.listFileFolders, { ...auth, ownerKey: "owner-b" })).toEqual([]);
    await expect(t.mutation(api.attachments.createFileFolder, { ...auth, name: "projects" })).rejects.toThrow("already exists");
    await expect(t.mutation(api.attachments.createFileFolder, { ...auth, name: "  " })).rejects.toThrow("1–64 characters");
    await expect(t.mutation(api.attachments.createFileFolder, { ...auth, name: "x".repeat(65) })).rejects.toThrow("1–64 characters");
    await expect(t.mutation(api.attachments.createFileFolder, { ...auth, serverToken: "wrong", name: "Private" })).rejects.toThrow("Unauthorized");
    await expect(t.mutation(api.attachments.createFileFolder, { ...auth, name: "Songs", parentFolderId: folderId })).rejects.toThrow("already exists");

    expect(await t.mutation(api.attachments.moveFileToFolder, {
      ...auth, attachmentId: file.id, folderId,
    })).toBe(true);
    expect(await t.query(api.attachments.getAttachmentDetails, {
      ...auth, attachmentId: file.id,
    })).toMatchObject({ folderId });
    expect(await t.mutation(api.attachments.moveFileToFolder, {
      ...auth, ownerKey: "owner-b", attachmentId: file.id, folderId,
    })).toBe(false);
    expect(await t.mutation(api.attachments.moveFileToFolder, {
      ...auth, attachmentId: file.id, folderId: null,
    })).toBe(true);
    expect((await t.query(api.attachments.getAttachmentDetails, {
      ...auth, attachmentId: file.id,
    }))?.folderId).toBeNull();
    expect(await t.mutation(api.attachments.moveFileToFolder, {
      ...auth, attachmentId: todoFile.id, folderId: nestedId,
    })).toBe(true);
    await t.mutation(api.attachments.updateVisibility, { ...auth, attachmentId: todoFile.id, visibility: "public" });
    expect(await t.query(api.attachments.getPublicAttachment, { ...auth, fileName: todoFile.fileName, folderPath: ["projects", "songs"] }))
      .toMatchObject({ _id: todoFile.id });
    expect(await t.query(api.attachments.getPublicAttachment, { ...auth, fileName: todoFile.fileName, folderPath: ["songs"] })).toBeNull();
    // Existing flat public links keep resolving after a file is moved into a folder.
    expect(await t.query(api.attachments.getPublicAttachment, { ...auth, fileName: todoFile.fileName })).toMatchObject({ _id: todoFile.id });
  });

  it("ensures nested folder paths idempotently and rejects traversal", async () => {
    const t = convexTest(schema, modules);
    const path = ["content", "2026", "10", "25"];
    const first = await t.mutation(api.attachments.ensureFileFolderPath, { ...auth, path });
    const second = await t.mutation(api.attachments.ensureFileFolderPath, { ...auth, path });
    expect(second).toBe(first);
    expect(await t.query(api.attachments.listFileFolders, auth)).toHaveLength(4);
    await expect(t.mutation(api.attachments.ensureFileFolderPath, { ...auth, path: ["content", "..", "secret"] })).rejects.toThrow("invalid name");
    await expect(t.mutation(api.attachments.ensureFileFolderPath, { ...auth, serverToken: "wrong", path })).rejects.toThrow("Unauthorized");
  });

  it("renames owned files and folders without colliding within a directory", async () => {
    const t = convexTest(schema, modules);
    const first = await t.mutation(api.attachments.createR2Attachment, upload);
    const second = await t.mutation(api.attachments.createR2Attachment, { ...upload, r2Key: "objects/report-2" });
    expect(await t.mutation(api.attachments.renameFileItem, { ...auth, itemId: first.id, name: first.fileName }))
      .toMatchObject({ id: first.id, fileName: first.fileName, type: "file" });
    expect(await t.mutation(api.attachments.renameFileItem, { ...auth, itemId: first.id, name: second.fileName }))
      .toMatchObject({ id: first.id, fileName: "report-2-2.pdf", type: "file" });
    expect(await t.mutation(api.attachments.renameFileItem, { ...auth, ownerKey: "owner-b", itemId: first.id, name: "private.pdf" })).toBeNull();
    await expect(t.mutation(api.attachments.renameFileItem, { ...auth, itemId: first.id, name: "../private.pdf" })).rejects.toThrow("cannot contain slashes");

    const folderId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Projects" });
    const siblingId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Archive" });
    expect(await t.mutation(api.attachments.renameFileItem, { ...auth, itemId: folderId, name: "Work" })).toEqual({ id: folderId, fileName: "Work", type: "folder" });
    expect(await t.query(api.attachments.listFileFolders, auth)).toEqual(expect.arrayContaining([
      expect.objectContaining({ _id: folderId, name: "Work", slug: "work" }),
    ]));
    await expect(t.mutation(api.attachments.renameFileItem, { ...auth, itemId: folderId, name: "Archive" })).rejects.toThrow("already exists");
    expect(await t.mutation(api.attachments.renameFileItem, { ...auth, ownerKey: "owner-b", itemId: siblingId, name: "Private" })).toBeNull();
    await expect(t.mutation(api.attachments.renameFileItem, { ...auth, itemId: folderId, name: "../Private" })).rejects.toThrow("cannot contain slashes");
  });

  it("deletes nested folders only after all contained attachments are removed", async () => {
    const t = convexTest(schema, modules);
    const rootId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Projects" });
    const childId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Drafts", parentFolderId: rootId });
    const siblingId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Keep" });
    const file = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, folderId: childId, r2Key: "objects/nested-report",
    });

    const page = await t.query(api.attachments.paginateFilesInFolder, {
      ...auth, folderId: childId, paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.page.map((item) => item._id)).toEqual([file.id]);
    await expect(t.mutation(api.attachments.deleteFileFolderTree, { ...auth, folderId: rootId }))
      .rejects.toThrow("Folder still contains files");
    expect(await t.mutation(api.attachments.deleteFileFolderTree, { ...auth, ownerKey: "owner-b", folderId: rootId })).toBeNull();

    await t.mutation(api.attachments.deleteAttachment, { ...auth, attachmentId: file.id });
    expect(await t.mutation(api.attachments.deleteFileFolderTree, { ...auth, folderId: rootId }))
      .toEqual({ deletedFolders: 2 });
    expect((await t.query(api.attachments.listFileFolders, auth)).map((folder) => folder._id)).toEqual([siblingId]);
    expect(await t.query(api.attachments.getAttachmentDetails, { ...auth, attachmentId: file.id })).toBeNull();
  });

  it("allows same file name in separate folders and resolves each public path", async () => {
    const t = convexTest(schema, modules);
    const leftFolderId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Left" });
    const rightFolderId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Right" });
    const left = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, fileName: "image.png", r2Key: "objects/left", folderId: leftFolderId,
    });
    const right = await t.mutation(api.attachments.createR2Attachment, {
      ...upload, fileName: "image.png", r2Key: "objects/right", folderId: rightFolderId,
    });
    expect(left.fileName).toBe("image.png");
    expect(right.fileName).toBe("image.png");
    await t.mutation(api.attachments.updateVisibility, { ...auth, attachmentId: left.id, visibility: "public" });
    await t.mutation(api.attachments.updateVisibility, { ...auth, attachmentId: right.id, visibility: "public" });
    expect(await t.query(api.attachments.getPublicAttachment, { ...auth, fileName: "image.png", folderPath: ["left"] })).toMatchObject({ _id: left.id });
    expect(await t.query(api.attachments.getPublicAttachment, { ...auth, fileName: "image.png", folderPath: ["right"] })).toMatchObject({ _id: right.id });
  });

  it("retains legacy shared files and Convex blobs during migration", async () => {
    const t = convexTest(schema, modules);
    const { id, storageId } = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["legacy"], { type: "text/plain" }));
      const id = await ctx.db.insert("attachments", {
        ownerKey: auth.ownerKey, parentKind: "file", parentId: "library",
        fileName: "legacy.txt", contentType: "text/plain", size: 6,
        storageId, status: "uploaded", createdAt: 1, updatedAt: 1,
      });
      return { id, storageId };
    });
    expect((await t.query(api.attachments.listPublicFiles, auth)).files).toHaveLength(1);
    const idArgs = { ...auth, attachmentId: id };
    await expect(t.mutation(api.attachments.updateVisibility, {
      ...idArgs, visibility: "private",
    })).rejects.toThrow("Migrate attachment");
    expect(await t.query(api.attachments.getAttachmentUrlByOwnerAndFileName, {
      ...auth, fileName: "legacy.txt",
    })).toBeTypeOf("string");
    await t.mutation(api.attachments.markR2Migrated, { ...idArgs, r2Key: "objects/legacy" });
    expect(await t.query(api.attachments.getAttachmentDetails, idArgs)).toMatchObject({
      _id: id, storageId, r2Key: "objects/legacy", storageProvider: "r2", visibility: "public",
    });
    expect(await t.run(async (ctx) => (await ctx.storage.get(storageId)) !== null)).toBe(true);
    const migration = await t.query(api.attachments.listAllForMigration, {
      serverToken: auth.serverToken,
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(migration.page[0]._id).toBe(id);
    expect(await t.mutation(api.attachments.updateVisibility, {
      ...idArgs, visibility: "private",
    })).toBe(true);
    expect(await t.run(async (ctx) => (await ctx.storage.get(storageId)) === null)).toBe(true);
    const privateFile = await t.query(api.attachments.getAttachmentDetails, idArgs);
    expect(privateFile?.storageId).toBeUndefined();
    expect(privateFile?.visibility).toBe("private");
    expect((await t.query(api.attachments.listPublicFiles, auth)).files).toHaveLength(0);
  });

  it("paginates explicit public files without exposing private rows or internal fields", async () => {
    const t = convexTest(schema, modules);
    const created: Array<{ id: Id<"attachments">; fileName: string }> = [];
    for (let i = 0; i < 3; i++) {
      created.push(await t.mutation(api.attachments.createR2Attachment, {
        ...upload, r2Key: `objects/public-${i}`, visibility: "public",
      }));
    }
    await t.mutation(api.attachments.createR2Attachment, upload);
    await t.mutation(api.attachments.createR2Attachment, {
      ...upload, ownerKey: "owner-b", r2Key: "objects/other-owner", visibility: "public",
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("attachments", {
        ownerKey: auth.ownerKey, parentKind: "file", parentId: "library",
        fileName: "legacy-public.txt", contentType: "text/plain", size: 6,
        status: "uploaded", createdAt: 1, updatedAt: 1,
      });
      await ctx.db.patch(created[0].id, { status: "deleted", deletedAt: Date.now() });
    });
    const args = { ...auth, paginationOpts: { numItems: 1, cursor: null } };
    await expect(t.query(api.attachments.paginatePublicFiles, {
      ...args, serverToken: "wrong",
    })).rejects.toThrow("Unauthorized");
    const first = await t.query(api.attachments.paginatePublicFiles, args);
    const second = await t.query(api.attachments.paginatePublicFiles, {
      ...auth, paginationOpts: { numItems: 1, cursor: first.continueCursor },
    });
    expect(first.isDone).toBe(false);
    expect(second.isDone).toBe(true);
    expect([first.page[0]._id, second.page[0]._id].sort()).toEqual(
      [created[1].id, created[2].id].sort(),
    );
    for (const row of [...first.page, ...second.page]) {
      expect(Object.keys(row).sort()).toEqual(
        ["_id", "fileName", "contentType", "size", "createdAt", "visibility", "folderPath"].sort(),
      );
      expect(row.visibility).toBe("public");
    }
    await expect(t.query(api.attachments.paginatePublicFiles, {
      ...auth, paginationOpts: { numItems: 101, cursor: null },
    })).rejects.toThrow("Page size");
  });

  it("paginates owner uploads without deleted files and validates uploads", async () => {
    const t = convexTest(schema, modules);
    for (const patch of [{ size: 0 }, { size: 1.5 }, { contentType: "text/html" }, { r2Key: "" }, { parentId: "not-library" }]) {
      await expect(t.mutation(api.attachments.createR2Attachment, { ...upload, ...patch })).rejects.toThrow();
    }
    for (let i = 0; i < 3; i++) {
      await t.mutation(api.attachments.createR2Attachment, { ...upload, r2Key: `objects/${i}` });
    }
    const page1 = await t.query(api.attachments.paginateFiles, {
      ...auth, paginationOpts: { numItems: 2, cursor: null },
    });
    const page2 = await t.query(api.attachments.paginateFiles, {
      ...auth, paginationOpts: { numItems: 2, cursor: page1.continueCursor },
    });
    expect(page1.page).toHaveLength(2);
    expect(page1.isDone).toBe(false);
    expect(page2.page).toHaveLength(1);
    expect(page2.isDone).toBe(true);
    expect((await t.query(api.attachments.paginateFiles, {
      ...auth, ownerKey: "owner-b", paginationOpts: { numItems: 2, cursor: null },
    })).page).toHaveLength(0);
  });
});

describe("trash, replace, sharing and links", () => {
  const make = (t: ReturnType<typeof convexTest>, extra: Record<string, unknown> = {}) =>
    t.mutation(api.attachments.createR2Attachment, { ...upload, visibility: "public", ...extra });
  const byName = (t: ReturnType<typeof convexTest>) =>
    t.query(api.attachments.getPublicAttachment, { ...auth, fileName: "report.pdf" });

  it("keeps a deleted file restorable and hidden until restored", async () => {
    const t = convexTest(schema, modules);
    const { id } = await make(t);
    await t.mutation(api.attachments.deleteAttachment, { ...auth, attachmentId: id });
    expect(await byName(t)).toBeNull();
    expect(await t.query(api.files.getPublicById, { serverToken: auth.serverToken, id })).toBeNull();
    expect(await t.query(api.files.listTrash, auth)).toHaveLength(1);
    expect(await t.mutation(api.files.restoreFile, { ...auth, ownerKey: "owner-b", attachmentId: id })).toBe(false);
    expect(await t.mutation(api.files.restoreFile, { ...auth, attachmentId: id })).toBe(true);
    expect((await byName(t))?._id).toBe(id);
    expect(await t.mutation(api.files.purgeFile, { ...auth, attachmentId: id })).toBe(false);
  });

  it("replaces contents under the same id and name, and restores the old version beside it", async () => {
    const t = convexTest(schema, modules);
    const { id } = await make(t);
    const replacement = { ...auth, attachmentId: id, r2Key: "objects/report-2", contentType: "application/pdf", size: 200 };
    expect(await t.mutation(api.files.replaceContent, replacement)).toEqual({ id, fileName: "report.pdf" });
    await t.mutation(api.files.replaceContent, replacement);
    await expect(t.mutation(api.files.replaceContent, { ...replacement, r2Key: "objects/x", contentType: "image/png" })).rejects.toThrow("same type");
    expect(await byName(t)).toMatchObject({ _id: id, r2Key: "objects/report-2", size: 200 });
    const [old] = await t.query(api.files.listTrash, auth);
    expect(old).toMatchObject({ r2Key: "objects/report-1", size: 100 });
    await t.mutation(api.files.restoreFile, { ...auth, attachmentId: old!._id });
    expect((await byName(t))?._id).toBe(id);
  });

  it("turns an expiring link private only for the latest expiry", async () => {
    const t = convexTest(schema, modules);
    const { id } = await make(t);
    await expect(t.mutation(api.files.setExpiry, { ...auth, attachmentId: id, expiresAt: Date.now() - 1 })).rejects.toThrow("future");
    const expiresAt = Date.now() + 60_000;
    await t.mutation(api.files.setExpiry, { ...auth, attachmentId: id, expiresAt });
    await t.mutation(internal.files.expire, { attachmentId: id, expiresAt: expiresAt - 1 });
    expect((await byName(t))?._id).toBe(id);
    await t.mutation(internal.files.expire, { attachmentId: id, expiresAt });
    expect(await byName(t)).toBeNull();
  });

  it("shares only public files of a shared folder", async () => {
    const t = convexTest(schema, modules);
    const folderId = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Physics" });
    await make(t, { folderId });
    await make(t, { folderId, fileName: "Secret.pdf", r2Key: "objects/secret", visibility: "private" });
    const get = () => t.query(api.files.getSharedFolder, { serverToken: auth.serverToken, folderId });
    expect(await get()).toBeNull();
    await t.mutation(api.files.setFolderShared, { ...auth, folderId, shared: true });
    expect((await get())?.files.map((file) => file.fileName)).toEqual(["report.pdf"]);
  });

  it("moves folders but never into themselves, and counts views", async () => {
    const t = convexTest(schema, modules);
    const outer = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Outer" });
    const inner = await t.mutation(api.attachments.createFileFolder, { ...auth, name: "Inner", parentFolderId: outer });
    await expect(t.mutation(api.files.moveFolder, { ...auth, folderId: outer, parentFolderId: inner })).rejects.toThrow("into itself");
    expect(await t.mutation(api.files.moveFolder, { ...auth, folderId: inner, parentFolderId: null })).toBe(true);
    const { id } = await make(t);
    await t.mutation(api.files.recordView, { serverToken: auth.serverToken, attachmentId: id });
    await t.mutation(api.files.recordView, { serverToken: auth.serverToken, attachmentId: id });
    const { page } = await t.query(api.attachments.paginateFiles, { ...auth, paginationOpts: { numItems: 10, cursor: null } });
    expect(page[0]).toMatchObject({ views: 2 });
  });
});
