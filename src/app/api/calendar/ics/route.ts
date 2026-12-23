import { createHash } from "node:crypto";

import { NextRequest, NextResponse } from "next/server";

import { api, convex } from "@/lib/convex-server";
import { buildIcsBody } from "@/lib/ics";

const CALENDAR_FEED_PREFIX = "icf";
const FEED_TOKEN_REGEX = /^icf_[A-Za-z0-9_-]{16,}$/;
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  if (!FEED_TOKEN_REGEX.test(token)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const keyHash = createHash("sha256").update(token).digest("hex");
  const key = await convex.query(api.apiKeys.getActiveByHash, { keyHash });

  if (!key || key.prefix !== CALENDAR_FEED_PREFIX) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const todos = await convex.query(api.todos.listAll, {
    ownerKey: key.ownerKey ?? null,
  });
  const openScheduledTodos = todos
    .filter((todo) => todo.status === "open")
    .sort((left, right) => {
      const leftStart = left.timeBlockStart ?? Number.MAX_SAFE_INTEGER;
      const rightStart = right.timeBlockStart ?? Number.MAX_SAFE_INTEGER;
      if (leftStart !== rightStart) {
        return leftStart - rightStart;
      }

      return right.createdAt - left.createdAt;
    });

  const events = await convex.query(api.events.list, {
    ownerKey: key.ownerKey ?? null,
    before: Date.now() + 2 * 365 * 24 * 60 * 60 * 1000,
  });
  const body = buildIcsBody(openScheduledTodos, events.map((event) => ({ ...event, id: event._id })));
  const etag = `"${createHash("sha1").update(body).digest("hex")}"`;
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control":
          "public, max-age=60, s-maxage=300, stale-while-revalidate=300",
      },
    });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="ibx-schedule.ics"',
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control":
        "public, max-age=60, s-maxage=300, stale-while-revalidate=300",
      "X-PUBLISHED-TTL": "PT5M",
    },
  });
}
