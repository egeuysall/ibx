import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { api, convex } from "@/lib/convex-server";
import { explained } from "@/lib/convex-errors";
import { meetingPath } from "@/lib/meet-server";
import { authorizeOwner } from "@/lib/owner-route";
import { guarded } from "@/lib/route-errors";

const settingsSchema = z.object({
  timezone: z.string().max(64), week: z.array(z.object({ from: z.number().int(), to: z.number().int() }).nullable()).length(7),
  gap: z.number().int(), notice: z.number(), ahead: z.number().int(), calendarId: z.string().max(64).optional(),
});

async function handleGET(request: NextRequest) {
  const { response, ownerKey, username } = await authorizeOwner(request);
  if (response) return response;
  const [home, name] = await Promise.all([convex.query(api.meetings.home, { ownerKey, now: Date.now() }), username()]);
  const link = (code: string) => `${request.nextUrl.origin}${meetingPath(name, code)}`;
  return NextResponse.json({
    ...home, username: name,
    meetings: home.meetings.map((meeting) => ({ ...meeting, url: link(meeting.code) })),
    past: home.past,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  const { response, ownerKey, username } = await authorizeOwner(request);
  if (response) return response;
  const code = randomBytes(12).toString("base64url");
  await convex.mutation(api.meetings.createInstant, { ownerKey, code });
  return NextResponse.json({ code, url: `${request.nextUrl.origin}${meetingPath(await username(), code)}` }, { status: 201 });
}

async function handlePATCH(request: NextRequest) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  const settings = body?.settings === undefined ? undefined : settingsSchema.safeParse(body.settings);
  if (settings?.success === false || (body?.booking === undefined ? !settings : typeof body.booking !== "boolean")) return NextResponse.json({ error: "Invalid setting." }, { status: 400 });
  await convex.mutation(api.meetings.setBooking, { ownerKey, on: body.booking, settings: settings?.data });
  return NextResponse.json({ ok: true });
}

export const GET = guarded("meet.home", handleGET);
export const POST = guarded("meet.create", explained(handlePOST));
export const PATCH = guarded("meet.settings", explained(handlePATCH));
