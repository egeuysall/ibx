import { describe, expect, test, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({ clerkClient: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({ api: {}, convex: {} }));

import { movedFolderPath } from "./public-file-lookup";

describe("moved library folders", () => {
  test("maps old folders to their place under www", () => {
    expect(movedFolderPath("egeuysall", ["content", "2026", "10"])).toEqual(["www", "content", "2026", "10"]);
    expect(movedFolderPath("egeuysall", ["photo-1080"])).toEqual(["www", "photos", "1080"]);
  });

  test("leaves other folders and users alone", () => {
    expect(movedFolderPath("egeuysall", ["school"])).toBeNull();
    expect(movedFolderPath("egeuysall", [])).toBeNull();
    expect(movedFolderPath("someone", ["content"])).toBeNull();
  });
});
