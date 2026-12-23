/** Shared by Convex and the server, so no imports. */
export type SearchKind = "todo" | "event" | "meeting" | "file";
export type SearchResult = { kind: SearchKind; id: string; title: string; snippet: string; href: string; date: number };

export const MAX_INDEXED_CHARS = 100_000;

export const searchWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

/** Every word has to appear, in any order. */
export const matches = (words: string[], ...texts: Array<string | null | undefined>) => {
  const text = texts.filter(Boolean).join("\n").toLowerCase();
  return words.every((word) => text.includes(word));
};

/** The words around the first hit, on one line. */
export function snippet(words: string[], text: string | null | undefined) {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  const lower = line.toLowerCase();
  const hits = words.map((word) => lower.indexOf(word)).filter((index) => index >= 0);
  const start = Math.max(0, (hits.length ? Math.min(...hits) : 0) - 40);
  return `${start ? "..." : ""}${line.slice(start, start + 140)}${line.length > start + 140 ? "..." : ""}`;
}
