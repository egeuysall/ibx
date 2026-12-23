import { icsResponse } from "@/lib/ics-response";
import { getSharedCalendarByName } from "@/lib/shared-calendar";

export async function GET(_request: Request, { params }: { params: Promise<{ username: string; name: string }> }) {
  const { username, name } = await params;
  return icsResponse(await getSharedCalendarByName(username, name));
}
