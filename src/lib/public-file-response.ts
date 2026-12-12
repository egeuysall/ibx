import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { streamStoredFile } from "@/lib/files-server";
import { getIbxSiteUrl } from "@/lib/landing-public-data";
import { truncateName } from "@/lib/file-preview";
import { escapeHtml, formatBytes, isLinkPreviewRequest } from "@/lib/public-file-lookup";
import { fileTypeLabel } from "@/components/files/file-utils";
import type { Doc } from "../../convex/_generated/dataModel";

/** A public file link: crawlers get preview tags, everyone else gets the bytes. */
export async function publicFileResponse(request: NextRequest, file: Doc<"attachments">, link: { path: string; image: string; by: string }) {
  const preview = isLinkPreviewRequest(request);
  if (request.nextUrl.searchParams.get("raw") !== "1" && preview) {
    const site = getIbxSiteUrl();
    const canonical = new URL(link.path, site).toString();
    const title = [truncateName(file.fileName, 60), link.by].filter(Boolean).join(" · ");
    const description = `${fileTypeLabel(file.contentType)} · ${formatBytes(file.size)} shared${link.by ? ` by ${link.by}` : ""} on ibx.`;
    const image = new URL(link.image, site).toString();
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
  // Count opens, not the follow-up range requests a PDF or video viewer makes.
  const range = request.headers.get("range");
  if (!preview && request.method === "GET" && (!range || range.startsWith("bytes=0-"))) {
    await convex.mutation(api.files.recordView, { attachmentId: file._id }).catch(() => undefined);
  }
  const response = await streamStoredFile(file, request, true);
  return response.status === 404 ? NextResponse.json({ error: "File not found." }, { status: 404 }) : response;
}
