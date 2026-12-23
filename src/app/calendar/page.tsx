import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { CalendarView } from "@/components/calendar/calendar-view";
import { getServerSession } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "calendar", robots: { index: false, follow: false } };

export default async function CalendarPage() {
  if (!await getServerSession()) redirect("/");
  return <CalendarView />;
}
