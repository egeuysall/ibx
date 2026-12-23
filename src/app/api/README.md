# ibx API (Bearer Key)

Use your API key (`iak_...`) as a Bearer token:

```bash
Authorization: Bearer iak_xxx...
```

Base URL (production):

```text
https://ibx.egeuysal.com
```

## Quick Start

```bash
export IBX_BASE_URL="https://ibx.egeuysal.com"
export IBX_API_KEY="iak_xxx..."
```

Check auth:

```bash
curl -sS "$IBX_BASE_URL/api/session" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

API key permissions:
- `read` => `GET/HEAD/OPTIONS` only
- `write` => `POST/PATCH/DELETE` only
- `both` => all operations

## Bearer-Key Endpoints

### `GET /api/todos`
List all todos.

Query:
- `today` optional (`YYYY-MM-DD`) for scheduling normalization.

```bash
curl -sS "$IBX_BASE_URL/api/todos?today=2026-04-03" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

### `POST /api/todos`
Create one todo.

Body fields:
- `title`: string, required, max 140 chars
- `notes`: string or `null`, optional, max 640 chars
- `dueDate`: `YYYY-MM-DD`, optional
- `estimatedHours`: number between `0.25` and `24`, optional
- `timeBlockStart`: unix timestamp in milliseconds, optional
- `recurrence`: `"none" | "daily" | "weekly" | "monthly"`, optional
- `priority`: `1 | 2 | 3`, optional, defaults to `1` for manual todos

```bash
curl -sS -X POST "$IBX_BASE_URL/api/todos" \
  -H "Authorization: Bearer $IBX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"email Pat","dueDate":"2026-04-03"}'
```

### `PATCH /api/todos/:todoId`
Update an existing todo.

Body fields:
- `status`: `"open"` or `"done"`
- `title`: string (required if provided, max 140 chars)
- `notes`: string or `null` (max 4000 chars)
- `dueDate`: `YYYY-MM-DD` or `null`
- `estimatedHours`: number between `0.25` and `24` (quarter-hour increments)
- `timeBlockStart`: unix timestamp in milliseconds or `null`
- `recurrence`: `"none" | "daily" | "weekly" | "monthly"`
- `priority`: `1 | 2 | 3`

```bash
curl -sS -X PATCH "$IBX_BASE_URL/api/todos/<todoId>" \
  -H "Authorization: Bearer $IBX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"done"}'
```

### `DELETE /api/todos/:todoId`
Delete a todo.

```bash
curl -sS -X DELETE "$IBX_BASE_URL/api/todos/<todoId>" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

### `GET /api/thoughts`
List thought runs.

```bash
curl -sS "$IBX_BASE_URL/api/thoughts" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

### `POST /api/thoughts/sync`
Upsert thought records from a client queue.

```bash
curl -sS -X POST "$IBX_BASE_URL/api/thoughts/sync" \
  -H "Authorization: Bearer $IBX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"thoughts":[{"externalId":"<uuid>","rawText":"draft follow-up","createdAt":1712443200000,"status":"pending","aiRunId":null}]}'
```

### `GET /api/thoughts/:externalId/todos`
List todos for a specific thought.

```bash
curl -sS "$IBX_BASE_URL/api/thoughts/<externalId>/todos?today=2026-04-03" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

### `GET /api/calendar/feed-token`
Get current active ICS feed token metadata (does not return raw token).

```bash
curl -sS "$IBX_BASE_URL/api/calendar/feed-token" \
  -H "Authorization: Bearer $IBX_API_KEY"
```

### `POST /api/calendar/feed-token`
Rotate calendar feed token and return a new private ICS URL.

```bash
curl -sS -X POST "$IBX_BASE_URL/api/calendar/feed-token" \
  -H "Authorization: Bearer $IBX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

### `GET /api/calendar/ics?token=...`
Read-only ICS feed URL for calendar subscription (private URL token).

```bash
curl -sS "$IBX_BASE_URL/api/calendar/ics?token=icf_xxx"
```

## MCP

`POST /api/mcp` is a stateless Streamable HTTP MCP server. Send the same Bearer key.

```bash
ibx mcp add   # signs you in, then adds it to Claude Code; other agents take the URL and header
```

## Search

- `GET /api/search?q=<words>` => `{ results: [{ kind, id, title, snippet, href, date }] }`
- `POST /api/search` reads the text of a few new files => `{ indexed, remaining }`

## Past meetings

- `GET /api/meet/:code/record` => `{ title, startsAt, notes, recordings, chat, transcript }`
- `POST /api/meet/:code/record` with `{ fileId }` attaches an uploaded video

## Calendars

Colors are gray shades `g1` to `g8`.

- `GET /api/calendars` => `{ calendars: [{ id, name, color, shareToken }] }`
- `POST /api/calendars` `{ name, color }` => `{ id }`
- `PATCH /api/calendars/:id` `{ name?, color?, shared? }`. A shared calendar is public at its `url` (`/:username/calendar/:name`, plus `/feed` to subscribe).
- `DELETE /api/calendars/:id` (its events move to another calendar)

## Events

Times are Unix milliseconds. `recurrence` is `none`, `daily`, `weekly` or `monthly`.

- `GET /api/events?before=<ms>` => `{ events }` that start before that time
- `POST /api/events` `{ title, notes, start, end, allDay, calendarId, recurrence, fileIds, todoIds, meet? }` => `{ id }`. `meet: true` makes it a 15 minute video meeting.
- `PUT /api/events/:id` same body without `meet`
- `DELETE /api/events/:id`
- `POST /api/events/:id/share` => public link. `DELETE` turns it off.

## Meetings

15 minutes each, at most 2 a day.

- `GET /api/meet` => `{ used, limit, booking, settings, username, meetings, past }`
- `POST /api/meet` => `{ code, url }` (instant meeting)
- `PATCH /api/meet` `{ booking?, settings? }`. `settings` is `{ timezone, week, gap, notice, ahead, calendarId? }`; `week` has 7 entries from Sunday, each `{ from, to }` in minutes after midnight or `null`.
- `DELETE /api/meet/:code` ends it for everyone
- `PATCH /api/meet/:code` `{ notes: boolean }` turns the AI summary on or off
- `GET /api/meet/:code/notes` => `{ title, notes, ended }`, the bullet-point summary, written on first request
- `POST /api/meet/:code/notes` makes a todo from the summary

### Public booking (no key)

- `GET /api/public/meet/:username` => `{ slots }` (Unix ms)
- `POST /api/public/meet/:username` `{ name, topic?, start }` => `{ url }`

## Server-Only Bri Publishing Config

`/api/publications/bri` publishes todo pages to Bri from the server. Configure:

```text
BRI_BASE_URL=https://bri.fyi
BRI_INTERNAL_API_KEY=<fallback Bri API key>
BRI_INTERNAL_API_KEYS_JSON={"clerk:user_abc":"iak_user_specific_key"}
```

`BRI_INTERNAL_API_KEYS_JSON` is optional. When present, IBX selects the key by the authenticated owner key. `BRI_INTERNAL_API_KEY` is used only for legacy ownerless sessions, not signed-in Clerk owners. Keep both variables server-only; never expose them with a `NEXT_PUBLIC_` prefix.

Users can also save their own Bri write API key from settings. IBX verifies the key with Bri, encrypts it server-side, stores only ciphertext plus prefix/last4 metadata, and uses it before the server fallback keys. Configure one stable server-side secret for encryption:

```text
BRI_CONNECTION_ENCRYPTION_KEY=<32+ random chars>
IBX_CONVEX_SERVER_SECRET=<32+ random chars shared with Convex>
```

If `BRI_CONNECTION_ENCRYPTION_KEY` is missing, IBX falls back to existing server secrets, but production should set it explicitly so key rotation is intentional. `IBX_CONVEX_SERVER_SECRET` must also be set in Convex env vars; it prevents direct public Convex calls from reading or mutating encrypted Bri connection rows.

## Notes

- Session-only endpoints (`/api/login`, `/api/logout`, `/api/api-keys*`) are for browser cookie auth, not for bearer-key integrations.
- Keep ICS feed URLs private; anyone with the tokenized URL can read scheduled open todos.
- Keep API keys server-side or in trusted environments.
