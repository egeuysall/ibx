import { NextRequest, NextResponse } from "next/server";
import { findPublicFile } from "@/lib/public-file-lookup";
import { publicFileResponse } from "@/lib/public-file-response";

export async function GET(request: NextRequest, { params }: { params: Promise<{ username: string; filePath: string[] }> }) {
  const { username, filePath } = await params;
  const file = await findPublicFile(username, filePath);
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  return publicFileResponse(request, file, {
    path: `/${encodeURIComponent(username)}/${filePath.map(encodeURIComponent).join("/")}`,
    image: `/api/public/file-og?u=${encodeURIComponent(username)}&p=${encodeURIComponent(filePath.join("/"))}`,
    by: `@${username.toLowerCase()}`,
  });
}
