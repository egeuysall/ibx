import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { EVENT_COLORS } from "@/lib/calendar";
import { explained } from "@/lib/convex-errors";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ id: string }> };

async function authorize(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return { response: unauthorizedJson() };
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  return denied ? { response: denied } : { ownerKey: getRouteAuthOwnerKey(auth) };
}

const result = (ok: boolean) => ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Calendar not found." }, { status: 404 });

async function handlePATCH(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorize(request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  if ((body?.name !== undefined && (typeof body.name !== "string" || !body.name.trim()))
    || (body?.color !== undefined && !EVENT_COLORS.includes(body.color))
    || (body?.shared !== undefined && typeof body.shared !== "boolean")) {
    return NextResponse.json({ error: "Invalid calendar." }, { status: 400 });
  }
  return result(await convex.mutation(api.calendars.update, {
    ownerKey, id: (await params).id, name: body?.name, color: body?.color,
    ...(body?.shared === undefined ? {} : { shareToken: body.shared ? randomBytes(18).toString("base64url") : null }),
  }));
}

async function handleDELETE(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorize(request);
  if (response) return response;
  return result(await convex.mutation(api.calendars.remove, { ownerKey, id: (await params).id }));
}

export const PATCH = guarded("calendars.item.patch", explained(handlePATCH));
export const DELETE = guarded("calendars.item.delete", explained(handleDELETE));
