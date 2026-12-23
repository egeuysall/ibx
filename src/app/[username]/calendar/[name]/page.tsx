import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SharedCalendarView } from "@/components/calendar/shared-calendar-view";
import { getSharedCalendarByName } from "@/lib/shared-calendar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "shared calendar", robots: { index: false, follow: false } };

export default async function NamedCalendarPage({ params }: { params: Promise<{ username: string; name: string }> }) {
  const { username, name } = await params;
  const calendar = await getSharedCalendarByName(username, name);
  if (!calendar) notFound();
  const { name: title, color, events } = calendar;
  return <SharedCalendarView calendar={{ name: title, color, events }} />;
}
