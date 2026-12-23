import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { api, convex } from "./convex-server";
import { storedFileUrl } from "./files-server";
import { MAX_INDEXED_CHARS } from "./search";

type Ai = { toMarkdown: (file: { name: string; blob: Blob }) => Promise<{ format: string; data?: string } | Array<{ format: string; data?: string }>> };

const PLAIN = /^(text\/|application\/(json|xml|yaml))/;
// Images are left out: describing them costs a vision model call each.
const DOCUMENT = /\.(pdf|docx|xlsx|xls|odt|ods|html?)$/i;
const MAX_PLAIN_BYTES = 1_000_000;
const MAX_DOCUMENT_BYTES = 5_000_000;
const BATCH = 4;

/** Reads the text of a few files that have not been read yet, so their contents can be searched. */
export async function indexFiles(ownerKey: string | null) {
  const { files, remaining } = await convex.query(api.search.unread, { ownerKey, limit: BATCH });
  let indexed = 0;
  for (const file of files) {
    try {
      const plain = PLAIN.test(file.contentType) && file.size <= MAX_PLAIN_BYTES;
      const document = !plain && DOCUMENT.test(file.fileName) && file.size <= MAX_DOCUMENT_BYTES;
      let text = "";
      if (plain || document) {
        const url = await storedFileUrl(file);
        const response = url ? await fetch(url, { cache: "no-store" }) : null;
        if (!response?.ok) throw new Error("Could not read the file.");
        if (plain) text = await response.text();
        else {
          const { env } = await getCloudflareContext({ async: true });
          const result = [await (env as unknown as { AI: Ai }).AI.toMarkdown({ name: file.fileName, blob: new Blob([await response.arrayBuffer()], { type: file.contentType }) })].flat()[0];
          // PDFs open with a metadata list that nobody searches for.
          text = result.format === "error" ? "" : (result.data ?? "").replace(/^[\s\S]*?\n## Contents\n/, "");
        }
      }
      await convex.mutation(api.search.saveText, { ownerKey, attachmentId: file._id, key: file.r2Key ?? file.storageId ?? "", text: text.slice(0, MAX_INDEXED_CHARS) });
      indexed += 1;
    } catch (error) {
      console.warn("search.index", { id: file._id, error: error instanceof Error ? error.message : "failed" });
    }
  }
  return { indexed, remaining: remaining - indexed };
}
