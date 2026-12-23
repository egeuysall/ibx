import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { MeetHome } from "@/components/meet/meet-home";
import { getServerSession } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "meet", robots: { index: false, follow: false } };

export default async function MeetPage() {
  if (!await getServerSession()) redirect("/");
  return <MeetHome />;
}
