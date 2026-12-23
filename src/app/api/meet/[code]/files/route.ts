import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { explained } from "@/lib/convex-errors";
import { ownerStoragePrefix } from "@/lib/file-upload-token";
import { CHAT_FILE_BYTES, CHAT_FILE_TYPES } from "@/lib/meet";
import { copyBytesToR2 } from "@/lib/r2-storage";
import { guarded } from "@/lib/route-errors";

/** An image or video sent in the chat, kept privately in the meeting owner's "meetings" folder. */
async function handlePOST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = { code, peerId: request.headers.get("x-peer-id") ?? "", secret: request.headers.get("x-peer-secret") ?? "" };
  const contentType = request.headers.get("content-type") ?? "";
  const size = Number(request.headers.get("content-length"));
  const tooBig = () => NextResponse.json({ error: `Send an image or video up to ${CHAT_FILE_BYTES / 1024 / 1024} MB.` }, { status: 400 });
  if (!CHAT_FILE_TYPES.includes(contentType) || size > CHAT_FILE_BYTES) return tooBig();
  let fileName = "file";
  try { fileName = decodeURIComponent(request.nextUrl.searchParams.get("name") ?? "file"); } catch { /* Keep the plain name. */ }
  fileName = fileName.replace(/[\\/\u0000-\u001f\u007f]/g, "-").trim().slice(-180) || "file";
  // Counted before the bytes are read, so only someone in the meeting can make the server take them in.
  const spent = await convex.mutation(api.meetings.spend, { ...me, kind: "upload" });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > CHAT_FILE_BYTES) return tooBig();
  const ownerKey = spent!.ownerKey;
  const r2Key = `${ownerStoragePrefix(ownerKey)}${randomUUID()}`;
  await copyBytesToR2(r2Key, bytes, contentType);
  const folderId = await convex.mutation(api.attachments.ensureFileFolderPath, { ownerKey, path: ["meetings"] });
  const file = await convex.mutation(api.attachments.createR2Attachment, {
    ownerKey, r2Key, parentKind: "file", parentId: "library", fileName, contentType, size: bytes.byteLength, visibility: "private", ...(folderId ? { folderId } : {}),
  });
  await convex.mutation(api.meetings.addFile, { ...me, fileId: file.id as never });
  return NextResponse.json({ id: file.id }, { status: 201 });
}

export const POST = guarded("meet.files", explained(handlePOST));
