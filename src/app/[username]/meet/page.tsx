import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { BookMeeting } from "@/components/meet/book-meeting";
import { ownerByUsername } from "@/lib/meet-server";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ username: string }> }): Promise<Metadata> {
  const { username } = await params;
  return { title: `meet with @${username.slice(0, 64).toLowerCase()}`, robots: { index: false, follow: false } };
}

export default async function BookPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  if (!await ownerByUsername(username)) notFound();
  return <BookMeeting username={username} />;
}
