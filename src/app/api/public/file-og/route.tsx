import { ImageResponse } from "next/og";
import { NextRequest, NextResponse } from "next/server";
import { api, convex } from "@/lib/convex-server";
import { fileTypeLabel } from "@/components/files/file-utils";
import { findPublicFile, formatBytes } from "@/lib/public-file-lookup";
import { storedFileUrl } from "@/lib/files-server";
import { MAX_PDF_BYTES, fitWithin, imagePreview, isTextPreviewable, renderPdfFirstPage, textPreviewLines, truncateName, type PreviewImage } from "@/lib/file-preview";

const EMBEDDABLE = new Set(["image/png", "image/jpeg", "image/gif"]);
const RADIUS = 6; // Tailwind rounded-md
const MAX_EMBED_BYTES = 8 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get("u") ?? "";
  const filePath = (request.nextUrl.searchParams.get("p") ?? "").split("/").filter(Boolean);
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const file = await (id ? convex.query(api.files.getPublicById, { id }) : findPublicFile(username, filePath)).catch(() => null);
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  const name = truncateName(file.fileName, 40);
  const ext = file.fileName.includes(".") ? file.fileName.split(".").pop()!.slice(0, 5).toUpperCase() : "";
  const label = ext || fileTypeLabel(file.contentType).toUpperCase();
  const isImage = EMBEDDABLE.has(file.contentType) && file.size <= MAX_EMBED_BYTES;
  const isPdf = file.contentType === "application/pdf" && file.size <= MAX_PDF_BYTES;
  const isText = isTextPreviewable(file.contentType);
  let preview: PreviewImage | null = null;
  let lines: string[] | null = null;
  if (isImage || isPdf || isText) {
    try {
      const url = await storedFileUrl(file);
      const response = url ? await fetch(url, { cache: "no-store", headers: isText ? { Range: "bytes=0-4095" } : {} }) : null;
      if (response?.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (isImage) preview = imagePreview(bytes, file.contentType);
        else if (isPdf) preview = await renderPdfFirstPage(bytes);
        else lines = textPreviewLines(bytes);
      }
    } catch {
      // Fall back to the file-type tile.
    }
  }
  const box = preview ? fitWithin(preview.width, preview.height, 520, 550) : null;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#050505", color: "#f5f5f5", fontFamily: "monospace" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, width: 600 }}>
        <div style={{ fontSize: 26, letterSpacing: 2 }}>ibx</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 26, color: "#a3a3a3" }}>{`${fileTypeLabel(file.contentType)} · ${formatBytes(file.size)}`}</div>
          <div style={{ fontSize: 44, lineHeight: 1.2, wordBreak: "break-all" }}>{name}</div>
        </div>
        <div style={{ fontSize: 20, color: "#737373" }}>{username ? `@${username.toLowerCase()} · ibx.egeuysal.com` : "ibx.egeuysal.com"}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 600, height: 630, padding: 40, background: "#0d0d0d" }}>
        {preview && box ? (
          <div style={{ display: "flex", width: box.width, height: box.height, borderRadius: RADIUS, backgroundImage: `url(${preview.src})`, backgroundSize: "100% 100%" }} />
        ) : lines ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, width: 440, height: 550, padding: 32, borderRadius: RADIUS, background: "#fafafa", color: "#171717", fontSize: 18, overflow: "hidden" }}>
            {lines.map((line, index) => <div key={index} style={{ display: "flex", minHeight: 24 }}>{line || " "}</div>)}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, width: 380, height: 460, borderRadius: RADIUS, border: "2px solid #2a2a2a", background: "#141414" }}>
            <div style={{ fontSize: 96, letterSpacing: 4, color: "#f5f5f5" }}>{label}</div>
            <div style={{ fontSize: 24, color: "#737373" }}>{formatBytes(file.size)}</div>
          </div>
        )}
      </div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
