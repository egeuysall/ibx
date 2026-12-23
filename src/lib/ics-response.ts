import { buildIcsBody } from "./ics";
import type { getSharedCalendar } from "./shared-calendar";

export function icsResponse(calendar: Awaited<ReturnType<typeof getSharedCalendar>>) {
  if (!calendar) return new Response("Not found.", { status: 404 });
  return new Response(buildIcsBody([], calendar.events, calendar.name), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // Not cached by shared caches, so turning sharing off takes effect at once.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
