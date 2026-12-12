import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { publicFileResponse } from "@/lib/public-file-response";

/** Permanent link: it follows the file through renames and moves. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const file = /^[a-z0-9]{20,64}$/.test(id) ? await convex.query(api.files.getPublicById, { id }) : null;
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  return publicFileResponse(request, file, { path: `/f/${id}`, image: `/api/public/file-og?id=${id}`, by: "" });
}
