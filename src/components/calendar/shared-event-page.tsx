import Link from "next/link";
import { Button } from "@/components/ui/button";
import { meetingPath } from "@/lib/meet-server";
import type { getSharedEvent } from "@/lib/shared-calendar";
import { SharedEvent } from "./shared-event";

export function SharedEventPageBody({ event }: { event: NonNullable<Awaited<ReturnType<typeof getSharedEvent>>> }) {
  return <main className="flex min-h-dvh items-center justify-center p-4">
    <div className="flex w-full max-w-xs flex-col gap-3">
      <h1 className="text-sm">{event.title}</h1>
      <SharedEvent start={event.start} end={event.end} allDay={event.allDay} recurrence={event.recurrence} />
      {event.meetingCode && <Button size="sm" nativeButton={false} render={<Link href={meetingPath(event.username, event.meetingCode)} />}>join meeting</Button>}
    </div>
  </main>;
}
