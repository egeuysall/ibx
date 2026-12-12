export type FileSortKey = "name" | "type" | "modified" | "public" | "views";
export type FileSort = { key: FileSortKey; direction: "asc" | "desc" } | null;

/** Click order on a column: ascending, descending, then back to the default order. */
export function nextSort(current: FileSort, key: FileSortKey): FileSort {
  if (current?.key !== key) return { key, direction: "asc" };
  return current.direction === "asc" ? { key, direction: "desc" } : null;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

export function sortFiles<T extends { fileName: string; createdAt: number; visibility: string; views?: number }>(
  files: T[], sort: FileSort, typeOf: (file: T) => string,
) {
  if (!sort) return files;
  const compare: Record<FileSortKey, (a: T, b: T) => number> = {
    name: (a, b) => byName(a.fileName, b.fileName),
    type: (a, b) => byName(typeOf(a), typeOf(b)),
    modified: (a, b) => a.createdAt - b.createdAt,
    public: (a, b) => byName(a.visibility, b.visibility),
    views: (a, b) => (a.views ?? 0) - (b.views ?? 0),
  };
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...files].sort((a, b) => sign * compare[sort.key](a, b) || byName(a.fileName, b.fileName));
}

/** Folders only have a name, so the other columns leave their order alone. */
export function sortFolders<T extends { name: string }>(folders: T[], sort: FileSort) {
  if (sort?.key !== "name") return folders;
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...folders].sort((a, b) => sign * byName(a.name, b.name));
}

const SORT_STORAGE_KEY = "ibx.files.sort";

export function parseSort(raw: string | null): FileSort {
  const [key, direction] = (raw ?? "").split(":");
  if (!["name", "type", "modified", "public", "views"].includes(key!) || (direction !== "asc" && direction !== "desc")) return null;
  return { key: key as FileSortKey, direction };
}

/** Storage can be missing or blocked, so sorting still works without it. */
export function loadSort(): FileSort {
  try {
    return parseSort(window.localStorage.getItem(SORT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveSort(sort: FileSort) {
  try {
    if (sort) window.localStorage.setItem(SORT_STORAGE_KEY, `${sort.key}:${sort.direction}`);
    else window.localStorage.removeItem(SORT_STORAGE_KEY);
  } catch {}
}
