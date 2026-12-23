import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { parseEventInput } from "@/lib/events-server";
import { explained } from "@/lib/convex-errors";
import { guarded } from "@/lib/route-errors";

async function handleGET(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const before = Number(request.nextUrl.searchParams.get("before"));
  if (!Number.isFinite(before) || before <= 0) return NextResponse.json({ error: "Invalid range." }, { status: 400 });
  const events = await convex.query(api.events.list, { ownerKey: getRouteAuthOwnerKey(auth), before });
  return NextResponse.json({
    events: events.map(({ _id, _creationTime, ownerKey, createdAt, updatedAt, ...event }) => ({ id: _id, ...event })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const event = parseEventInput(body);
  if (!event) return NextResponse.json({ error: "Invalid event." }, { status: 400 });
  const meetingCode = body?.meet === true ? randomBytes(12).toString("base64url") : undefined;
  const id = await convex.mutation(api.events.create, { ownerKey: getRouteAuthOwnerKey(auth), ...event, meetingCode });
  return NextResponse.json({ id }, { status: 201 });
}

export const GET = guarded("events.list", handleGET);
export const POST = guarded("events.create", explained(handlePOST));
