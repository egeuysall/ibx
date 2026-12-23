import { describe, expect, it } from "vitest";
import { matches, searchWords, snippet } from "./search";

describe("search", () => {
  it("needs every word, ignoring case and order", () => {
    expect(matches(searchWords("Friday calendar"), "the CALENDAR ships", "on friday")).toBe(true);
    expect(matches(searchWords("friday meeting"), "calendar ships friday")).toBe(false);
  });
  it("shows the text around the hit", () => {
    expect(snippet(["needle"], `${"a ".repeat(100)}needle here`)).toMatch(/^\.\.\..*needle here$/);
  });
});
