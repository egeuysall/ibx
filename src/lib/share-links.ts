/** Readable public addresses. Used by the server and by Convex, so no imports. */
export const slugify = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "untitled";

export const calendarPath = (username: string | null, name: string, token: string) =>
  username ? `/${username}/calendar/${encodeURIComponent(slugify(name))}` : `/c/${token}`;

/** The token at the end keeps two events with one title apart. */
export const eventPath = (username: string | null, title: string, token: string) =>
  username ? `/${username}/event/${encodeURIComponent(slugify(title))}-${token}` : `/e/${token}`;
