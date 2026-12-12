import { NextRequest, NextResponse } from "next/server";
import { streamStoredFile } from "@/lib/files-server";
import { getIbxSiteUrl } from "@/lib/landing-public-data";
import { truncateName } from "@/lib/file-preview";
import { escapeHtml, findPublicFile, formatBytes, isLinkPreviewRequest } from "@/lib/public-file-lookup";
import { fileTypeLabel } from "@/components/files/file-utils";

export async function GET(request: NextRequest, { params }: { params: Promise<{ username: string; filePath: string[] }> }) {
  const { username, filePath } = await params;
  const file = await findPublicFile(username, filePath);
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  if (request.nextUrl.searchParams.get("raw") !== "1" && isLinkPreviewRequest(request)) {
    const site = getIbxSiteUrl();
    const pathname = `/${encodeURIComponent(username)}/${filePath.map(encodeURIComponent).join("/")}`;
    const canonical = new URL(pathname, site).toString();
    const title = `${truncateName(file.fileName, 60)} · @${username.toLowerCase()}`;
    const description = `${fileTypeLabel(file.contentType)} · ${formatBytes(file.size)} shared by @${username.toLowerCase()} on ibx.`;
    const image = new URL(`/api/public/file-og?u=${encodeURIComponent(username)}&p=${encodeURIComponent(filePath.join("/"))}`, site).toString();
    const t = escapeHtml(title), d = escapeHtml(description), c = escapeHtml(canonical), i = escapeHtml(image);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${t}</title>
<meta name="description" content="${d}"><link rel="canonical" href="${c}">
<meta property="og:type" content="website"><meta property="og:site_name" content="ibx"><meta property="og:url" content="${c}">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${i}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${i}">
<meta name="robots" content="index, follow, max-image-preview:large"></head><body><a href="${c}">${escapeHtml(truncateName(file.fileName, 60))}</a></body></html>`;
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  }
  return streamStoredFile(file, request, true);
}
