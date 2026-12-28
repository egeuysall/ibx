import { apiClient } from "@/lib/apiClient";
import { request } from "@/components/calendar/request";

/**
 * Recordings are written to this browser as they are made, so closing the tab mid-call or mid-upload loses
 * nothing: whatever is left over is uploaded the next time the owner opens the meet page.
 */
export type Recording = { id: string; code: string; name: string; type: string };
type Chunk = Recording & { blob: Blob };

async function store<T>(mode: IDBTransactionMode, run: (chunks: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("ibx-recordings", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("chunks", { autoIncrement: true }).createIndex("id", "id");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction("chunks", mode);
      const result = run(transaction.objectStore("chunks"));
      transaction.oncomplete = () => resolve(result?.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export const keepChunk = (recording: Recording, blob: Blob) => store("readwrite", (chunks) => { chunks.add({ ...recording, blob }); });

const forget = (id: string) => store("readwrite", (chunks) => {
  const keys = chunks.index("id").getAllKeys(id);
  keys.onsuccess = () => { for (const key of keys.result) chunks.delete(key); };
});

/** Holds a recording while one tab is working on it, so another tab does not upload it half made. */
export const hold = (id: string, work: () => Promise<unknown>) =>
  navigator.locks ? navigator.locks.request(id, work) : work();

export async function upload(recording: Recording, file: File, onProgress?: (fraction: number) => void) {
  const link = (body: unknown) => request(`/api/meet/${recording.code}/record`, "POST", body);
  const send = () => apiClient.uploadAttachmentFile({ parentKind: "file", parentId: "library", file, onProgress });
  let id: string;
  try {
    // One more try before giving up: a call that just ended is often on a shaky connection.
    ({ id } = await send().catch(send));
  } catch (reason) {
    // The bucket refuses uploads from a developer's machine, so there the bytes go through the app.
    if (process.env.NODE_ENV !== "development") throw reason;
    const response = await fetch(`/api/meet/${recording.code}/record`, { method: "POST", headers: { "Content-Type": recording.type }, body: file });
    if (!response.ok) throw reason;
    await forget(recording.id);
    return;
  }
  // It is in the drive now; uploading it again would only make a copy.
  await forget(recording.id).catch(() => {});
  await link({ fileId: id }).catch(() => link({ fileId: id }));
}

/** Uploads anything an earlier tab never finished. Returns how many were saved. */
export async function recover() {
  const chunks = (await store<Chunk[]>("readonly", (all) => all.getAll())) ?? [];
  const groups = Map.groupBy(chunks, (chunk) => chunk.id);
  let saved = 0;
  for (const [id, parts] of groups) {
    const work = async () => {
      // Read again under the lock: the tab that made it may have just finished.
      const rows = (await store<Chunk[]>("readonly", (all) => all.index("id").getAll(id))) ?? [];
      if (!rows.length) return;
      const { code, name, type } = parts[0];
      await upload({ id, code, name, type }, new File(rows.map((row) => row.blob), name, { type }));
      saved += 1;
    };
    const run = navigator.locks ? navigator.locks.request(id, { ifAvailable: true }, async (lock) => { if (lock) await work(); }) : work();
    await run.catch((reason) => console.error("meet.recording.recover", reason));
  }
  return saved;
}
