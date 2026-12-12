import { describe, expect, test } from "vitest";

import { nextSort, parseSort, sortFiles, sortFolders } from "./file-sort";

const files = [
  { fileName: "img-10.jpg", createdAt: 3, visibility: "private" },
  { fileName: "img-2.jpg", createdAt: 1, visibility: "public" },
  { fileName: "a.pdf", createdAt: 2, visibility: "public" },
];
const names = (list: { fileName: string }[]) => list.map((file) => file.fileName);
const typeOf = (file: { fileName: string }) => file.fileName.split(".").at(-1)!;

describe("file sorting", () => {
  test("cycles ascending, descending, off and restarts on another column", () => {
    const asc = nextSort(null, "name");
    const desc = nextSort(asc, "name");
    expect(asc).toEqual({ key: "name", direction: "asc" });
    expect(desc).toEqual({ key: "name", direction: "desc" });
    expect(nextSort(desc, "name")).toBeNull();
    expect(nextSort(desc, "type")).toEqual({ key: "type", direction: "asc" });
  });

  test("sorts names numerically and dates both ways without mutating", () => {
    expect(names(sortFiles(files, { key: "name", direction: "asc" }, typeOf))).toEqual(["a.pdf", "img-2.jpg", "img-10.jpg"]);
    expect(names(sortFiles(files, { key: "modified", direction: "desc" }, typeOf))).toEqual(["img-10.jpg", "a.pdf", "img-2.jpg"]);
    expect(names(files)).toEqual(["img-10.jpg", "img-2.jpg", "a.pdf"]);
  });

  test("breaks ties by name", () => {
    expect(names(sortFiles(files, { key: "public", direction: "desc" }, typeOf))).toEqual(["a.pdf", "img-2.jpg", "img-10.jpg"]);
  });

  test("restores a saved sort and ignores junk", () => {
    expect(parseSort("modified:desc")).toEqual({ key: "modified", direction: "desc" });
    expect(parseSort(null)).toBeNull();
    expect(parseSort("size:asc")).toBeNull();
    expect(parseSort("name:sideways")).toBeNull();
  });

  test("folders only reorder by name", () => {
    const folders = [{ name: "b" }, { name: "a" }];
    expect(sortFolders(folders, { key: "modified", direction: "asc" })).toEqual(folders);
    expect(sortFolders(folders, { key: "name", direction: "asc" })).toEqual([{ name: "a" }, { name: "b" }]);
  });
});
