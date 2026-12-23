import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { parseEventInput } from "@/lib/events-server";
import { explained } from "@/lib/convex-errors";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ id: string }> };

async function authorize(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return { response: unauthorizedJson() };
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  return denied ? { response: denied } : { ownerKey: getRouteAuthOwnerKey(auth) };
}

const result = (ok: boolean) => ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Event not found." }, { status: 404 });

async function handlePUT(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorize(request);
  if (response) return response;
  const event = parseEventInput(await request.json().catch(() => null));
  if (!event) return NextResponse.json({ error: "Invalid event." }, { status: 400 });
  return result(await convex.mutation(api.events.update, { ownerKey, id: (await params).id, ...event }));
}

async function handleDELETE(request: NextRequest, { params }: Context) {
  const { response, ownerKey } = await authorize(request);
  if (response) return response;
  return result(await convex.mutation(api.events.remove, { ownerKey, id: (await params).id }));
}

export const PUT = guarded("events.item.put", explained(handlePUT));
export const DELETE = guarded("events.item.delete", handleDELETE);
