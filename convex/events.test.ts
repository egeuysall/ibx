// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const auth = { serverToken: "test-storage-secret-at-least-32-characters", ownerKey: "owner-a" };
const event = {
  title: "Dinner", notes: null, start: 1_000_000, end: 4_600_000, allDay: false,
  recurrence: "daily" as const, fileIds: [], todoIds: [],
};

beforeEach(() => { vi.stubEnv("IBX_CONVEX_SERVER_SECRET", auth.serverToken); });
afterEach(() => vi.unstubAllEnvs());

describe("calendar events", () => {
  it("keeps events and references private to their owner", async () => {
    const t = convexTest(schema, modules);
    const [mine] = await t.mutation(api.calendars.ensureDefault, auth);
    const fields = { ...event, calendarId: mine._id };
    const id = await t.mutation(api.events.create, { ...auth, ...fields });
    const other = { ...auth, ownerKey: "owner-b" };
    expect(await t.query(api.events.list, { ...other, before: 9_000_000 })).toEqual([]);
    expect(await t.mutation(api.events.update, { ...other, id, ...fields })).toBe(false);
    expect(await t.mutation(api.events.remove, { ...other, id })).toBe(false);
    const theirs = await t.run((ctx) => ctx.db.insert("attachments", {
      ownerKey: "owner-b", parentKind: "file", parentId: "library", fileName: "x.pdf",
      contentType: "application/pdf", size: 1, status: "uploaded", createdAt: 1, updatedAt: 1,
    }));
    await expect(t.mutation(api.events.create, { ...auth, ...fields, fileIds: [theirs] })).rejects.toThrow("Referenced item not found");
    await expect(t.mutation(api.events.create, { ...auth, ...fields, end: event.start })).rejects.toThrow("End must be after start");
    await expect(t.mutation(api.events.create, { ...other, ...fields })).rejects.toThrow("Calendar not found");
    expect(await t.mutation(api.events.remove, { ...auth, id })).toBe(true);
  });

  it("shares only names and times, and stops when sharing is off", async () => {
    const t = convexTest(schema, modules);
    const [mine] = await t.mutation(api.calendars.ensureDefault, auth);
    await t.mutation(api.events.create, { ...auth, ...event, calendarId: mine._id, notes: "private note" });
    const read = (shareToken: string) => t.query(api.calendars.getShared, { serverToken: auth.serverToken, shareToken });
    await t.mutation(api.calendars.update, { ...auth, id: mine._id, shareToken: "first-token" });
    await t.mutation(api.calendars.update, { ...auth, id: mine._id, shareToken: "second-token" });
    const shared = await read("first-token");
    expect(shared?.events).toHaveLength(1);
    expect(JSON.stringify(shared)).not.toContain("private note");
    // The owner key only reaches the server, which uses it to build the address.
    expect(Object.keys(shared!.events[0]).sort()).toEqual(["allDay", "end", "id", "recurrence", "start", "title"]);
    const named = (slug: string) => t.query(api.calendars.getSharedByName, { ...auth, slug });
    expect((await named("personal"))?.name).toBe("personal");
    await expect(t.mutation(api.calendars.create, { ...auth, name: "Personal!", color: "g1" })).rejects.toThrow("already have a calendar");
    expect(await read("second-token")).toBeNull();
    await t.mutation(api.calendars.update, { ...auth, id: mine._id, shareToken: null });
    expect(await named("personal")).toBeNull();
    expect(await read("first-token")).toBeNull();
  });

  it("moves events when a calendar is deleted and keeps the last one", async () => {
    const t = convexTest(schema, modules);
    const [first] = await t.mutation(api.calendars.ensureDefault, auth);
    await expect(t.mutation(api.calendars.remove, { ...auth, id: first._id })).rejects.toThrow("at least one");
    const second = await t.mutation(api.calendars.create, { ...auth, name: "school", color: "g4" });
    await t.mutation(api.events.create, { ...auth, ...event, calendarId: second });
    expect(await t.mutation(api.calendars.remove, { ...auth, id: second })).toBe(true);
    const events = await t.query(api.events.list, { ...auth, before: 9_000_000 });
    expect(events.map((item) => item.calendarId)).toEqual([first._id]);
  });
});
