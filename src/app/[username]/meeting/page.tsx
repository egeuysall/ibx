import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { api, convex } from "@/lib/convex-server";
import { meetingState } from "@/lib/meet";
import { ownerByUsername } from "@/lib/meet-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "meeting", robots: { index: false, follow: false } };

/** One standing link: it leads to whichever of this person's meetings is open right now. */
export default async function CurrentMeetingPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const ownerKey = await ownerByUsername(username);
  if (!ownerKey) notFound();
  const now = Date.now();
  const { meetings } = await convex.query(api.meetings.home, { ownerKey, now });
  // A booked meeting's link belongs to the person who booked it, so only instant meetings open from here.
  const open = meetings.find((meeting) => meeting.title === "instant meeting" && meetingState(meeting, now) === "open");
  if (open) redirect(`/${username}/meeting/${open.code}`);
  return <main className="flex min-h-dvh items-center justify-center p-4 text-sm">
    <p>@{username.toLowerCase()} is not in a meeting right now.</p>
  </main>;
}
