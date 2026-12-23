import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { authorizeOwner } from "@/lib/owner-route";
import { eventPath } from "@/lib/share-links";
import { guarded } from "@/lib/route-errors";

type Context = { params: Promise<{ id: string }> };

async function change(request: NextRequest, context: Context, shared: boolean) {
  const { response, ownerKey, username } = await authorizeOwner(request);
  if (response) return response;
  const result = await convex.mutation(api.events.share, { ownerKey, id: (await context.params).id, token: shared ? randomBytes(6).toString("hex") : null });
  if (!result) return NextResponse.json({ error: "Event not found." }, { status: 404 });
  return NextResponse.json({ url: result.token ? `${request.nextUrl.origin}${eventPath(await username(), result.title, result.token)}` : null });
}

export const POST = guarded("events.share", (request: NextRequest, context: Context) => change(request, context, true));
export const DELETE = guarded("events.unshare", (request: NextRequest, context: Context) => change(request, context, false));
