import "server-only";
import { api, convex } from "./convex-server";
import { ownerByUsername, usernameOf } from "./meet-server";

export async function getSharedCalendar(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  return convex.query(api.calendars.getShared, { shareToken: token });
}

export async function getSharedCalendarByName(username: string, name: string) {
  const ownerKey = await ownerByUsername(username);
  if (!ownerKey) return null;
  let slug: string;
  try { slug = decodeURIComponent(name); } catch { return null; }
  return convex.query(api.calendars.getSharedByName, { ownerKey, slug });
}

export async function getSharedEvent(token: string) {
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) return null;
  const event = await convex.query(api.events.getShared, { shareToken: token });
  return event && { ...event, token, username: await usernameOf(event.ownerKey) };
}
