import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { MeetingRoom } from "@/components/meet/meeting-room";
import { api, convex } from "@/lib/convex-server";
import { meetingPath, usernameOf } from "@/lib/meet-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "meeting", robots: { index: false, follow: false } };

export default async function MeetingPage({ params }: { params: Promise<{ code: string; username?: string }> }) {
  const { code, username } = await params;
  const meeting = /^[A-Za-z0-9_-]{16}$/.test(code) ? await convex.query(api.meetings.info, { code }) : null;
  if (!meeting) notFound();
  // /m/<code> moves to the owner's address; this component also serves that address.
  const owner = username ? null : await usernameOf(meeting.ownerKey);
  if (owner) redirect(meetingPath(owner, code));
  return <MeetingRoom code={code} title={meeting.title} />;
}
