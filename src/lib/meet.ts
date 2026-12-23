/** The limits that keep meetings cheap. Video, audio and chat go browser to browser and never touch the server. */
export const MEETING_MS = 15 * 60_000;
export const MEETINGS_PER_DAY = 2;
export const MAX_PEERS = 4;
export const EARLY_JOIN_MS = 5 * 60_000;
export const PEER_STALE_MS = 25_000;
export const CHAT_FILE_BYTES = 10 * 1024 * 1024;
export const CHAT_FILES_PER_MEETING = 20;
export const CHAT_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"];
/** Each person sends their own audio in slices this long to be written down. */
export const NOTES_SLICE_MS = 30_000;
export const AI_CALLS_PER_MEETING = 150;
export const MAX_BOOKING_DAYS = 60;

/** When someone can be booked. Minutes are counted from midnight in `timezone`; `week` starts on Sunday. */
export type BookingSettings = {
  timezone: string;
  week: Array<{ from: number; to: number } | null>;
  /** Minutes kept free before and after anything already on the calendar. */
  gap: number;
  /** Hours of warning needed before a booking. */
  notice: number;
  /** How many days ahead can be booked. */
  ahead: number;
  /** Calendar that bookings are written to; the first one when unset. */
  calendarId?: string;
};

export const DEFAULT_BOOKING: BookingSettings = {
  timezone: "America/Chicago", week: Array.from({ length: 7 }, () => ({ from: 9 * 60, to: 21 * 60 })), gap: 0, notice: 1, ahead: 14,
};

function wall(format: Intl.DateTimeFormat, time: number) {
  const part = Object.fromEntries(format.formatToParts(time).map((item) => [item.type, Number(item.value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute);
}

/** Every half hour the settings offer, before anything already booked is taken out. */
export function bookingSlots(settings: BookingSettings, now: number) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: settings.timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const today = new Date(wall(format, now));
  const earliest = now + settings.notice * 3_600_000;
  const slots: number[] = [];
  for (let day = 0; day < Math.min(settings.ahead, MAX_BOOKING_DAYS); day += 1) {
    const date = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + day);
    const window = settings.week[new Date(date).getUTCDay()];
    if (!window) continue;
    for (let minutes = window.from; minutes + MEETING_MS / 60_000 <= window.to; minutes += 30) {
      const guess = date + minutes * 60_000;
      const start = guess - (wall(format, guess) - guess);
      if (start > earliest) slots.push(start);
    }
  }
  return slots;
}

/** The day a meeting counts against, in the app's configured timezone. */
export const meetingDay = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(time);

/** When a meeting can be joined: from shortly before its start, then 15 minutes from the first person in. */
export function meetingState(meeting: { startsAt: number; startedAt: number | null; endedAt?: number }, now: number) {
  if (meeting.endedAt !== undefined) return "ended";
  if (meeting.startedAt !== null) return now < meeting.startedAt + MEETING_MS ? "open" : "ended";
  if (now < meeting.startsAt - EARLY_JOIN_MS) return "early";
  return now < meeting.startsAt + MEETING_MS ? "open" : "ended";
}
