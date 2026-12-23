import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SharedEventPageBody } from "@/components/calendar/shared-event-page";
import { getSharedEvent } from "@/lib/shared-calendar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "shared event", robots: { index: false, follow: false } };

export default async function NamedEventPage({ params }: { params: Promise<{ username: string; slug: string }> }) {
  const { username, slug } = await params;
  // New links end in a 12 character hex token; older ones are a whole 24 character token.
  const event = await getSharedEvent(/-([a-f0-9]{12})$/.exec(slug)?.[1] ?? slug.slice(-24));
  if (!event || event.username?.toLowerCase() !== username.toLowerCase()) notFound();
  return <SharedEventPageBody event={event} />;
}
