export const TRASH_DAYS = 30;

export function isTrashExpired(deletedAt: number | null | undefined, now: number) {
  return typeof deletedAt === "number" && now - deletedAt > TRASH_DAYS * 24 * 60 * 60_000;
}

export function trashDaysLeft(deletedAt: number, now: number) {
  return Math.max(0, TRASH_DAYS - Math.floor((now - deletedAt) / (24 * 60 * 60_000)));
}
