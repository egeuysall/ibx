import { describe, expect, test, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({ clerkClient: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({ api: {}, convex: {} }));

import { movedFolderPaths } from "./public-file-lookup";

describe("moved library folders", () => {
  test("maps old folders to their place under www", () => {
    expect(movedFolderPaths("egeuysall", ["content", "2026", "10"])).toEqual([["www", "content", "2026", "10"]]);
    expect(movedFolderPaths("egeuysall", ["photo-1080"])).toEqual([["www", "photos", "1080"]]);
  });

  test("looks for old school links in the subject folders", () => {
    expect(movedFolderPaths("egeuysall", ["school"])).toContainEqual(["school", "physics"]);
    expect(movedFolderPaths("egeuysall", ["school", "physics"])).toEqual([]);
  });

  test("leaves other folders and users alone", () => {
    expect(movedFolderPaths("egeuysall", [])).toEqual([]);
    expect(movedFolderPaths("someone", ["content"])).toEqual([]);
  });
});
