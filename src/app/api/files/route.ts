import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, getRouteAuthUsername, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { serializeFile } from "@/lib/files-server";
import { buildFolderPaths, folderSlug } from "@/lib/file-folders";

export async function GET(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const cursor = request.nextUrl.searchParams.get("cursor");
  if (cursor && cursor.length > 4_000) return NextResponse.json({ error: "Invalid cursor." }, { status: 400 });
  try {
    const [result, folders, username] = await Promise.all([
      convex.query(api.attachments.paginateFiles, { ownerKey: getRouteAuthOwnerKey(auth), paginationOpts: { numItems: 100, cursor } }),
      convex.query(api.attachments.listFileFolders, { ownerKey: getRouteAuthOwnerKey(auth) }),
      getRouteAuthUsername(auth),
    ]);
    const folderEntries = folders.map((folder) => ({
      id: folder._id,
      name: folder.name,
      slug: folder.slug || folderSlug(folder.name),
      parentFolderId: folder.parentFolderId ?? null,
      shared: folder.shared ?? false,
    }));
    const folderPaths = buildFolderPaths(folderEntries);
    return NextResponse.json({
      files: result.page.map((file) => ({ ...serializeFile(file, request.nextUrl.origin, username,
        file.folderId ? folderPaths.get(file.folderId) ?? [] : []), views: file.views })),
      folders: folderEntries.map((folder) => ({ ...folder, path: folderPaths.get(folder.id) ?? [] })),
      cursor: result.isDone ? null : result.continueCursor, isDone: result.isDone, username,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (cursor) return NextResponse.json({ error: "Invalid file-list cursor." }, { status: 400 });
    throw error;
  }
}

export async function POST(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (typeof body?.path === "string") {
    const path = body.path.trim().replace(/^\/+|\/+$/g, "").split("/");
    if (path.length > 20 || path.some((part: string) => !part || part.length > 64 || part === "." || part === ".." || /[\\\\\u0000-\u001f\u007f]/.test(part))) {
      return NextResponse.json({ error: "Folder path contains an invalid name." }, { status: 400 });
    }
    try {
      const id = await convex.mutation(api.attachments.ensureFileFolderPath, {
        ownerKey: getRouteAuthOwnerKey(auth), path,
      });
      const folders = await convex.query(api.attachments.listFileFolders, { ownerKey: getRouteAuthOwnerKey(auth) });
      const folder = folders.find((item) => item._id === id);
      return NextResponse.json({ folder: folder && { id, name: folder.name, parentFolderId: folder.parentFolderId ?? null } }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create folder path." }, { status: 400 });
    }
  }
  if (typeof body?.name !== "string" || body.name.length > 64) {
    return NextResponse.json({ error: "Folder names must be 1–64 characters." }, { status: 400 });
  }
  const parentFolderId = body.parentFolderId ?? null;
  if (parentFolderId !== null && (typeof parentFolderId !== "string" || !/^[a-z0-9]{20,64}$/.test(parentFolderId))) {
    return NextResponse.json({ error: "Parent folder not found." }, { status: 400 });
  }
  try {
    const id = await convex.mutation(api.attachments.createFileFolder, {
      ownerKey: getRouteAuthOwnerKey(auth), name: body.name, parentFolderId: parentFolderId as never,
    });
    return NextResponse.json({ folder: { id, name: body.name.trim(), parentFolderId } }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create folder." }, { status: 400 });
  }
}
