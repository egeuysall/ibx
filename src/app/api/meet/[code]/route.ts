import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { explained } from "@/lib/convex-errors";
import { storedFileUrl } from "@/lib/files-server";
import { transcribe } from "@/lib/meet-server";
import { authorizeOwner } from "@/lib/owner-route";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ code: string }> };
const bad = () => NextResponse.json({ error: "Invalid request." }, { status: 400 });
const MAX_AUDIO_CHARS = 2_000_000;

/** Tells the room whether the viewer owns it, which decides whether they see the owner's controls. */
async function handleGET(request: NextRequest, { params }: Context) {
  const auth = await getRouteAuth(request);
  const meeting = auth ? await convex.query(api.meetings.info, { code: (await params).code }) : null;
  return NextResponse.json({ owner: !!auth && !!meeting && meeting.ownerKey === getRouteAuthOwnerKey(auth) });
}

/** The owner ends the meeting for everyone. */
async function handleDELETE(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const ok = await convex.mutation(api.meetings.end, { ownerKey, code: (await params).code });
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "Meeting not found." }, { status: 404 });
}

async function handlePATCH(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  if (typeof body?.notes !== "boolean") return bad();
  const ok = await convex.mutation(api.meetings.setNotes, { ownerKey, code: (await params).code, on: body.notes });
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "Meeting not found." }, { status: 404 });
}

/**
 * Open to guests: the unguessable meeting code is the invitation. No cookie or account is read here, and the
 * secret handed out on join is what lets a browser act as that participant.
 */
async function handlePOST(request: NextRequest, { params }: Context) {
  const { code } = await params;
  const raw = await request.text();
  if (!/^[A-Za-z0-9_-]{16}$/.test(code) || raw.length > MAX_AUDIO_CHARS + 1_000) return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return bad(); }

  if (body.action === "join" && typeof body.name === "string") {
    const peerId = randomBytes(9).toString("base64url");
    const secret = randomBytes(18).toString("base64url");
    const joined = await convex.mutation(api.meetings.join, { code, peerId, secret, name: body.name });
    return NextResponse.json({ ...joined, peerId, secret });
  }
  if (typeof body.peerId !== "string" || typeof body.secret !== "string") return bad();
  const me = { code, peerId: body.peerId, secret: body.secret };

  if (body.action === "leave") {
    await convex.mutation(api.meetings.leave, me);
    return NextResponse.json({ ok: true });
  }
  if (body.action === "sync" && Array.isArray(body.send)
    && body.send.every((item) => typeof item?.to === "string" && typeof item?.data === "string")) {
    const result = await convex.mutation(api.meetings.sync, { ...me, send: body.send.map(({ to, data }) => ({ to, data })) });
    return result ? NextResponse.json(result) : NextResponse.json({ ended: true });
  }
  if (body.action === "line" && typeof body.text === "string") {
    await convex.mutation(api.meetings.addLine, { ...me, text: body.text });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "chat" && typeof body.text === "string") {
    await convex.mutation(api.meetings.chat, { ...me, text: body.text });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "transcribe" && typeof body.audio === "string" && body.audio.length <= MAX_AUDIO_CHARS) {
    if (!await convex.mutation(api.meetings.spend, { ...me, kind: "ai" })) return NextResponse.json({ ok: false });
    const text = await transcribe(body.audio);
    // Sizes only, never the words: enough to tell a silent mic from a slice that never arrived.
    console.info("meet.transcribe", { audioChars: body.audio.length, textChars: text.length });
    if (text) await convex.mutation(api.meetings.addLine, { ...me, text });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "file" && typeof body.fileId === "string") {
    const spent = await convex.mutation(api.meetings.spend, { ...me, kind: "read" });
    if (!spent!.fileIds.includes(body.fileId as never)) return NextResponse.json({ error: "File not found." }, { status: 404 });
    const file = await convex.query(api.attachments.getAttachmentDetails, { ownerKey: spent!.ownerKey, attachmentId: body.fileId as never });
    const url = file && await storedFileUrl(file);
    const stored = url ? await fetch(url, { cache: "no-store" }) : null;
    if (!file || !stored?.ok) return NextResponse.json({ error: "File not found." }, { status: 404 });
    return new NextResponse(stored.body, { headers: { "Content-Type": file.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  }
  return bad();
}

export const GET = guarded("meet.owner", handleGET);
export const POST = guarded("meet.room", explained(handlePOST));
export const PATCH = guarded("meet.notes.toggle", handlePATCH);
export const DELETE = guarded("meet.end", handleDELETE);
