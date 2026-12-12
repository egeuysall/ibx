import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, unauthorizedJson, validateApiKeyPermission } from "@/lib/auth-server";
import { api, convex } from "@/lib/convex-server";
import { purgeStoredFile } from "@/lib/files-server";
import { TRASH_DAYS, isTrashExpired } from "@/lib/file-trash";

/** Lists the trash, permanently removing anything that has been in it for longer than 30 days. */
export async function GET(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return unauthorizedJson();
  const denied = validateApiKeyPermission(request, auth);
  if (denied) return denied;
  const files = await convex.query(api.files.listTrash, { ownerKey: getRouteAuthOwnerKey(auth) });
  const expired = files.filter((file) => isTrashExpired(file.deletedAt, Date.now()));
  for (let index = 0; index < expired.length; index += 8) {
    await Promise.allSettled(expired.slice(index, index + 8).map(purgeStoredFile));
  }
  return NextResponse.json({
    days: TRASH_DAYS,
    files: files.filter((file) => !expired.includes(file)).map((file) => ({
      id: file._id, fileName: file.fileName, contentType: file.contentType, size: file.size, deletedAt: file.deletedAt ?? 0,
    })).sort((a, b) => b.deletedAt - a.deletedAt),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
