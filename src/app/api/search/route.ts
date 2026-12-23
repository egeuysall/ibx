import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { authorizeOwner } from "@/lib/owner-route";
import { guarded } from "@/lib/route-errors";
import { indexFiles } from "@/lib/search-server";

async function handleGET(request: NextRequest) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (query.length < 2) return NextResponse.json({ results: [] });
  const args = { ownerKey, query };
  const groups = await Promise.all([
    convex.query(api.search.todos, args), convex.query(api.search.events, args),
    convex.query(api.search.meetings, args), convex.query(api.search.files, args),
  ]);
  return NextResponse.json({ results: groups.flat() }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Reads a few more files. Called until nothing is left. */
async function handlePOST(request: NextRequest) {
  const { response, ownerKey } = await authorizeOwner(request);
  if (response) return response;
  return NextResponse.json(await indexFiles(ownerKey));
}

export const GET = guarded("search", handleGET);
export const POST = guarded("search.index", handlePOST);
