import { clerkClient } from "@clerk/nextjs/server";
import { api, convex } from "@/lib/convex-server";

// Folders whose files moved deeper. Old links keep serving the same files.
const MOVED_FOLDERS: Record<string, string[][]> = {
  content: [["www", "content"]],
  photo: [["www", "photos", "og"]],
  "photo-1080": [["www", "photos", "1080"]],
};
const SCHOOL_SUBFOLDERS = ["physics", "ap-lang", "sat"];

export function movedFolderPaths(username: string, folderPath: string[]) {
  if (username !== "egeuysall") return [];
  if (folderPath.length === 1 && folderPath[0] === "school") return SCHOOL_SUBFOLDERS.map((name) => ["school", name]);
  return (MOVED_FOLDERS[folderPath[0] ?? ""] ?? []).map((target) => [...target, ...folderPath.slice(1)]);
}

export async function findPublicFile(username: string, filePath: string[]) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(username) || !filePath?.length || filePath.length > 21) return null;
  const fileName = filePath.at(-1) ?? "";
  const folderPath = filePath.slice(0, -1);
  if (!fileName || fileName.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(fileName) ||
      folderPath.some((part) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(part))) return null;
  const { data: users } = await (await clerkClient()).users.getUserList({ username: [username], limit: 1 });
  const owner = users.find((user) => user.username === username);
  if (!owner) return null;
  const lookup = (path: string[]) => convex.query(api.attachments.getPublicAttachment, { ownerKey: `clerk:${owner.id}`, fileName, folderPath: path });
  let found = await lookup(folderPath);
  for (const path of movedFolderPaths(username, folderPath)) {
    if (found) break;
    found = await lookup(path);
  }
  return found;
}

const CRAWLERS = /facebookexternalhit|twitterbot|slackbot|slack-imgproxy|discordbot|linkedinbot|whatsapp|telegrambot|applebot|skypeuripreview|googlebot|bingbot|redditbot|pinterest|embedly|iframely|mastodon|bluesky|cardyb/i;

export function isLinkPreviewRequest(request: Request) {
  if (!CRAWLERS.test(request.headers.get("user-agent") ?? "")) return false;
  return !(request.headers.get("accept") ?? "").toLowerCase().startsWith("image/");
}

export function formatBytes(size: number) {
  return size < 1024 * 1024 ? `${Math.max(1, Math.ceil(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
