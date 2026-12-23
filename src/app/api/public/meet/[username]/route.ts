import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { validateUnsafeRequestOrigin } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { explained } from "@/lib/convex-errors";
import { meetingPath, ownerByUsername } from "@/lib/meet-server";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ username: string }> };
const closed = () => NextResponse.json({ error: "This person is not taking bookings." }, { status: 404 });

async function handleGET(_request: NextRequest, { params }: Context) {
  const ownerKey = await ownerByUsername((await params).username);
  const slots = ownerKey ? await convex.query(api.meetings.openSlots, { ownerKey }) : null;
  return slots ? NextResponse.json({ slots }, { headers: { "Cache-Control": "no-store" } }) : closed();
}

async function handlePOST(request: NextRequest, { params }: Context) {
  const denied = validateUnsafeRequestOrigin(request);
  if (denied) return denied;
  const { username } = await params;
  const ownerKey = await ownerByUsername(username);
  if (!ownerKey) return closed();
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || typeof body?.start !== "number") {
    return NextResponse.json({ error: "Pick a name and a free time." }, { status: 400 });
  }
  const code = randomBytes(12).toString("base64url");
  await convex.mutation(api.meetings.book, { ownerKey, code, name: body.name, topic: typeof body.topic === "string" ? body.topic : "", start: body.start });
  return NextResponse.json({ url: `${request.nextUrl.origin}${meetingPath(username, code)}` }, { status: 201 });
}

export const GET = guarded("public.meet.slots", handleGET);
export const POST = guarded("public.meet.book", explained(handlePOST));
