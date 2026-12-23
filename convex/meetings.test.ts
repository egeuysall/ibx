// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const serverToken = "test-storage-secret-at-least-32-characters";
const auth = { serverToken, ownerKey: "owner-a" };
const room = { serverToken, code: "abcdefgh12345678" };

beforeEach(() => { vi.stubEnv("IBX_CONVEX_SERVER_SECRET", serverToken); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-22T18:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("meetings", () => {
  it("allows two a day, and deleting an unused scheduled one frees its slot", async () => {
    const t = convexTest(schema, modules);
    const [calendar] = await t.mutation(api.calendars.ensureDefault, auth);
    const event = { ...auth, calendarId: calendar._id, title: "sync", notes: null, start: Date.now() + 3_600_000, end: Date.now() + 7_200_000,
      allDay: false, recurrence: "weekly" as const, fileIds: [], todoIds: [] };
    await t.mutation(api.meetings.createInstant, { ...auth, code: room.code });
    const id = await t.mutation(api.events.create, { ...event, meetingCode: "scheduled0000001" });
    const [saved] = await t.query(api.events.list, { ...auth, before: Date.now() + 9_000_000 });
    expect([saved.end - saved.start, saved.recurrence]).toEqual([900_000, "none"]);
    await expect(t.mutation(api.meetings.createInstant, { ...auth, code: "third00000000000" })).rejects.toThrow("2 meetings a day");
    expect((await t.query(api.meetings.home, { ...auth, now: Date.now() })).used).toBe(2);
    await t.mutation(api.events.remove, { ...auth, id });
    await t.mutation(api.meetings.createInstant, { ...auth, code: "third00000000000" });
  });

  it("caps the room, keeps signals to their recipient and ends after 15 minutes", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.meetings.createInstant, { ...auth, code: room.code });
    const join = (n: number) => t.mutation(api.meetings.join, { ...room, peerId: `p${n}`, secret: `s${n}`, name: `n${n}` });
    for (const n of [1, 2, 3, 4]) await join(n);
    await expect(join(5)).rejects.toThrow("full");
    const sync = (n: number, secret = `s${n}`, send: Array<{ to: string; data: string }> = []) => t.mutation(api.meetings.sync, { ...room, peerId: `p${n}`, secret, send });
    await sync(1, "s1", [{ to: "p2", data: "offer" }]);
    expect(await sync(2, "wrong")).toBeNull();
    expect((await sync(3))?.signals).toEqual([]);
    expect((await sync(2))?.signals).toEqual([{ from: "p1", data: "offer" }]);
    expect((await sync(2))?.signals).toEqual([]);
    vi.setSystemTime(Date.now() + 15 * 60_000);
    expect(await sync(1)).toBeNull();
    await expect(join(6)).rejects.toThrow("ended");
  });

  it("books only when allowed and only free times, and the owner can end it", async () => {
    const t = convexTest(schema, modules);
    const owner = { serverToken, ownerKey: "owner-a" };
    const start = Date.now() + 2 * 3_600_000;
    const book = (code: string) => t.mutation(api.meetings.book, { ...owner, code, name: "sam", topic: "", start });
    expect(await t.query(api.meetings.openSlots, owner)).toBeNull();
    await expect(book("booked0000000001")).rejects.toThrow("no longer free");
    await t.mutation(api.meetings.setBooking, { ...auth, on: true });
    await book("booked0000000001");
    const open = await t.query(api.meetings.openSlots, owner);
    expect(open).not.toContain(start);
    expect(open).toContain(start + 1_800_000);
    await t.mutation(api.meetings.setBooking, { ...auth, settings: { timezone: "America/Chicago", week: Array(7).fill({ from: 540, to: 1260 }), gap: 30, notice: 1, ahead: 14 } });
    expect(await t.query(api.meetings.openSlots, owner)).not.toContain(start + 1_800_000);
    await expect(book("booked0000000002")).rejects.toThrow("no longer free");
    expect(await t.mutation(api.meetings.end, { serverToken, ownerKey: "owner-b", code: "booked0000000001" })).toBe(false);
    expect(await t.mutation(api.meetings.end, { ...auth, code: "booked0000000001" })).toBe(true);
    await expect(t.mutation(api.meetings.join, { serverToken, code: "booked0000000001", peerId: "p", secret: "s", name: "n" })).rejects.toThrow("ended");
  });
});
