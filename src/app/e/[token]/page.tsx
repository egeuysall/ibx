import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { SharedEventPageBody } from "@/components/calendar/shared-event-page";
import { eventPath } from "@/lib/share-links";
import { getSharedEvent } from "@/lib/shared-calendar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "shared event", robots: { index: false, follow: false } };

export default async function SharedEventPage({ params }: { params: Promise<{ token: string }> }) {
  const event = await getSharedEvent((await params).token);
  if (!event) notFound();
  if (event.username) redirect(eventPath(event.username, event.title, event.token));
  return <SharedEventPageBody event={event} />;
}
