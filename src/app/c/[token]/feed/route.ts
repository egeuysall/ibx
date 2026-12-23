import { icsResponse } from "@/lib/ics-response";
import { getSharedCalendar } from "@/lib/shared-calendar";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  return icsResponse(await getSharedCalendar((await params).token));
}
