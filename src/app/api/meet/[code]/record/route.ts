import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { meetingNotes } from "@/lib/meet-server";
import { ownerStoragePrefix } from "@/lib/file-upload-token";
import { authorizeOwner } from "@/lib/owner-route";
import { copyBytesToR2 } from "@/lib/r2-storage";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ code: string }> };
const missing = () => NextResponse.json({ error: "Meeting not found." }, { status: 404 });

/** A past meeting's recordings, chat, transcript and summary. */
async function handleGET(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const { code } = await params;
  const history = await convex.query(api.meetings.history, { ownerKey, code });
  if (!history) return missing();
  // A summary that cannot be written must not hide the rest.
  const notes = await meetingNotes(ownerKey, code).then((result) => result?.notes ?? null, () => null);
  return NextResponse.json({ ...history, notes }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Attaches an uploaded recording to the meeting and files it with the meeting's other files. */
async function handlePOST(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const contentType = request.headers.get("content-type") ?? "";
  // The bucket only takes browser uploads from the live site, so on a developer's machine the bytes come through here.
  const raw = process.env.NODE_ENV === "development" && contentType.startsWith("video/");
  const body = raw ? null : await request.json().catch(() => null);
  if (!raw && typeof body?.fileId !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  let fileId = body?.fileId as never;
  if (raw) {
    const bytes = new Uint8Array(await request.arrayBuffer());
    const r2Key = `${ownerStoragePrefix(ownerKey)}${randomUUID()}`;
    await copyBytesToR2(r2Key, bytes, contentType);
    const file = await convex.mutation(api.attachments.createR2Attachment, {
      ownerKey, r2Key, parentKind: "file", parentId: "library", contentType, size: bytes.byteLength, visibility: "private",
      fileName: `recording ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.${contentType.slice(6)}`,
    });
    fileId = file.id as never;
  }
  if (!await convex.mutation(api.meetings.addRecording, { ownerKey, code: (await params).code, fileId })) return missing();
  const folderId = await convex.mutation(api.attachments.ensureFileFolderPath, { ownerKey, path: ["meetings"] });
  if (folderId) await convex.mutation(api.attachments.moveFileToFolder, { ownerKey, attachmentId: fileId, folderId });
  return NextResponse.json({ ok: true }, { status: 201 });
}

export const GET = guarded("meet.history", handleGET);
export const POST = guarded("meet.recording", handlePOST);
