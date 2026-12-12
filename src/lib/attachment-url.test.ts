import { defaultAttachmentDirectory } from "./attachment-policy";
import { describe, expect, it } from "vitest";
import { buildAttachmentViewUrl } from "./attachment-url";

describe("attachment view URLs", () => {
  it("uses the authenticated file route for private attachments", () => {
    expect(buildAttachmentViewUrl("abc123", null)).toBe("/api/attachments/abc123/file");
  });

  it("uses the public URL only when one exists", () => {
    expect(buildAttachmentViewUrl("abc123", "https://ibx.example/ege/folder/file.pdf"))
      .toBe("https://ibx.example/ege/folder/file.pdf");
  });
});

it("task and thought files default to the notes folder", () => {
  expect(defaultAttachmentDirectory({ parentKind: "todo" })).toBe("notes");
  expect(defaultAttachmentDirectory({ parentKind: "thought" })).toBe("notes");
  expect(defaultAttachmentDirectory({ parentKind: "file" })).toBeUndefined();
  expect(defaultAttachmentDirectory({ parentKind: "todo", folderId: "abc" })).toBeUndefined();
  expect(defaultAttachmentDirectory({ parentKind: "todo", directory: "/school" })).toBe("/school");
});
