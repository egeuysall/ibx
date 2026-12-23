import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, getRouteAuthUsername, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { EVENT_COLORS } from "@/lib/calendar";
import { explained } from "@/lib/convex-errors";
import { calendarPath } from "@/lib/share-links";
import { guarded } from "@/lib/route-errors";

async function handleGET(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const calendars = await convex.mutation(api.calendars.ensureDefault, { ownerKey: getRouteAuthOwnerKey(auth) });
  const username = calendars.some((calendar) => calendar.shareToken) ? await getRouteAuthUsername(auth) : null;
  return NextResponse.json({
    calendars: calendars.map(({ _id, name, color, shareToken }) => ({
      id: _id, name, color, shareToken, url: shareToken ? `${request.nextUrl.origin}${calendarPath(username, name, shareToken)}` : null,
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || !body.name.trim() || !EVENT_COLORS.includes(body.color)) {
    return NextResponse.json({ error: "Invalid calendar." }, { status: 400 });
  }
  const id = await convex.mutation(api.calendars.create, { ownerKey: getRouteAuthOwnerKey(auth), name: body.name, color: body.color });
  return NextResponse.json({ id }, { status: 201 });
}

export const GET = guarded("calendars.list", handleGET);
export const POST = guarded("calendars.create", explained(handlePOST));
