import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { SharedCalendarView } from "@/components/calendar/shared-calendar-view";
import { usernameOf } from "@/lib/meet-server";
import { calendarPath } from "@/lib/share-links";
import { getSharedCalendar } from "@/lib/shared-calendar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "shared calendar", robots: { index: false, follow: false } };

/** Kept for accounts without a username; with one, the readable address is used. */
export default async function SharedCalendarPage({ params }: { params: Promise<{ token: string }> }) {
  const calendar = await getSharedCalendar((await params).token);
  if (!calendar) notFound();
  const username = await usernameOf(calendar.ownerKey);
  if (username) redirect(calendarPath(username, calendar.name, calendar.token));
  const { name, color, events } = calendar;
  return <SharedCalendarView calendar={{ name, color, events }} />;
}
