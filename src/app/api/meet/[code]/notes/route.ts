import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { meetingNotes } from "@/lib/meet-server";
import { authorizeOwner } from "@/lib/owner-route";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ code: string }> };
const missing = () => NextResponse.json({ error: "Meeting not found." }, { status: 404 });

async function handleGET(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const result = await meetingNotes(ownerKey, (await params).code);
  return result ? NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } }) : missing();
}

/** Makes a todo out of the notes. */
async function handlePOST(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const result = await meetingNotes(ownerKey, (await params).code);
  if (!result) return missing();
  if (!result.notes) return NextResponse.json({ error: "There are no notes for this meeting yet." }, { status: 400 });
  const title = `follow up: ${result.title}`.slice(0, 140);
  const externalId = `manual-${randomUUID()}`;
  const createdAt = Date.now();
  const thoughtId = await convex.mutation(api.thoughts.upsert, { ownerKey, externalId, rawText: title, createdAt, status: "done", synced: true, aiRunId: null });
  const id = await convex.mutation(api.todos.createOne, {
    ownerKey, thoughtId, thoughtExternalId: externalId, title, notes: result.notes.slice(0, 640),
    dueDate: null, estimatedHours: null, timeBlockStart: null, recurrence: "none", priority: 2, source: "manual",
  });
  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export const GET = guarded("meet.notes", handleGET);
export const POST = guarded("meet.notes.todo", handlePOST);
