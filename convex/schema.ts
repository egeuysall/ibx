import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  sessions: defineTable({
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_expiresAt", ["expiresAt"]),
  apiKeys: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    name: v.string(),
    keyHash: v.string(),
    prefix: v.string(),
    last4: v.string(),
    permission: v.optional(
      v.union(v.literal("read"), v.literal("write"), v.literal("both")),
    ),
    createdAt: v.number(),
    revokedAt: v.union(v.number(), v.null()),
  })
    .index("by_keyHash", ["keyHash"])
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"])
    .index("by_createdAt", ["createdAt"])
    .index("by_revokedAt_and_createdAt", ["revokedAt", "createdAt"]),
  cliAuthCodes: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    codeHash: v.string(),
    codeChallenge: v.string(),
    redirectUri: v.string(),
    state: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.union(v.number(), v.null()),
  })
    .index("by_codeHash", ["codeHash"])
    .index("by_expiresAt", ["expiresAt"]),
  thoughts: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    externalId: v.string(),
    rawText: v.string(),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
    version: v.optional(v.number()),
    deletedAt: v.optional(v.union(v.number(), v.null())),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("done"),
      v.literal("failed"),
    ),
    synced: v.boolean(),
    aiRunId: v.union(v.string(), v.null()),
  })
    .index("by_externalId", ["externalId"])
    .index("by_ownerKey_and_externalId", ["ownerKey", "externalId"])
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"])
    .index("by_createdAt", ["createdAt"]),
  todos: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    thoughtId: v.id("thoughts"),
    thoughtExternalId: v.optional(v.string()),
    externalId: v.optional(v.string()),
    title: v.string(),
    notes: v.union(v.string(), v.null()),
    notesJson: v.optional(v.union(v.string(), v.null())),
    notesHtml: v.optional(v.union(v.string(), v.null())),
    status: v.union(v.literal("open"), v.literal("done")),
    dueDate: v.optional(v.union(v.number(), v.null())),
    estimatedHours: v.optional(v.union(v.number(), v.null())),
    timeBlockStart: v.optional(v.union(v.number(), v.null())),
    priority: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3))),
    recurrence: v.optional(
      v.union(
        v.literal("none"),
        v.literal("daily"),
        v.literal("weekly"),
        v.literal("monthly"),
      ),
    ),
    source: v.optional(v.union(v.literal("ai"), v.literal("manual"))),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
    version: v.optional(v.number()),
    deletedAt: v.optional(v.union(v.number(), v.null())),
  })
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"])
    .index("by_ownerKey_and_updatedAt", ["ownerKey", "updatedAt"])
    .index("by_ownerKey_and_externalId", ["ownerKey", "externalId"])
    .index("by_thoughtId_and_createdAt", ["thoughtId", "createdAt"])
    .index("by_createdAt", ["createdAt"]),
  syncOperations: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    opId: v.string(),
    clientId: v.string(),
    entityType: v.union(v.literal("todo"), v.literal("thought")),
    entityId: v.string(),
    operation: v.union(
      v.literal("create"),
      v.literal("update"),
      v.literal("delete"),
      v.literal("toggle"),
    ),
    status: v.union(
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("conflict"),
    ),
    serverId: v.union(v.string(), v.null()),
    message: v.union(v.string(), v.null()),
    createdAt: v.number(),
  })
    .index("by_ownerKey_and_opId", ["ownerKey", "opId"])
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"]),
  fileTexts: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    attachmentId: v.id("attachments"),
    text: v.string(),
  })
    .index("by_attachmentId", ["attachmentId"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["ownerKey"] }),
  calendars: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    name: v.string(),
    color: v.union(v.literal("g1"), v.literal("g2"), v.literal("g3"), v.literal("g4"), v.literal("g5"), v.literal("g6"), v.literal("g7"), v.literal("g8")),
    // Present only while the calendar is public. Turning sharing off and on again gives a new link.
    shareToken: v.union(v.string(), v.null()),
    createdAt: v.number(),
  })
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"])
    .index("by_shareToken", ["shareToken"]),
  meetings: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    code: v.string(),
    title: v.string(),
    startsAt: v.number(),
    // The day it counts against for the daily limit.
    day: v.string(),
    startedAt: v.union(v.number(), v.null()),
    joins: v.number(),
    endedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    notesOff: v.optional(v.boolean()),
    aiCalls: v.optional(v.number()),
    uploads: v.optional(v.number()),
    fileIds: v.optional(v.array(v.id("attachments"))),
    recordingIds: v.optional(v.array(v.id("attachments"))),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_ownerKey_and_day", ["ownerKey", "day"])
    .index("by_ownerKey_and_startsAt", ["ownerKey", "startsAt"]),
  meetingSettings: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    // Whether anyone may book a time from the public meet page.
    booking: v.boolean(),
    timezone: v.optional(v.string()),
    week: v.optional(v.array(v.union(v.object({ from: v.number(), to: v.number() }), v.null()))),
    gap: v.optional(v.number()),
    notice: v.optional(v.number()),
    ahead: v.optional(v.number()),
    calendarId: v.optional(v.id("calendars")),
  }).index("by_ownerKey", ["ownerKey"]),
  // The chat as it happened, for the owner to read afterwards.
  meetingChat: defineTable({
    meetingId: v.id("meetings"),
    name: v.string(),
    text: v.string(),
    fileId: v.optional(v.id("attachments")),
  }).index("by_meetingId", ["meetingId"]),
  meetingTranscript: defineTable({
    meetingId: v.id("meetings"),
    name: v.string(),
    text: v.string(),
  }).index("by_meetingId", ["meetingId"]),
  meetingPeers: defineTable({
    meetingId: v.id("meetings"),
    peerId: v.string(),
    secret: v.string(),
    name: v.string(),
    lastSeen: v.number(),
  }).index("by_meetingId", ["meetingId"]),
  // Short-lived connection setup messages. Video, audio and chat never come here.
  meetingSignals: defineTable({
    meetingId: v.id("meetings"),
    to: v.string(),
    from: v.string(),
    data: v.string(),
  }).index("by_meetingId_and_to", ["meetingId", "to"]),
  calendarEvents: defineTable({
    meetingCode: v.optional(v.string()),
    shareToken: v.optional(v.string()),
    calendarId: v.id("calendars"),
    ownerKey: v.union(v.string(), v.null()),
    title: v.string(),
    notes: v.union(v.string(), v.null()),
    start: v.number(),
    end: v.number(),
    allDay: v.boolean(),
    recurrence: v.union(v.literal("none"), v.literal("daily"), v.literal("weekly"), v.literal("monthly")),
    fileIds: v.array(v.id("attachments")),
    todoIds: v.array(v.id("todos")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_ownerKey_and_start", ["ownerKey", "start"])
    .index("by_calendarId_and_start", ["calendarId", "start"])
    .index("by_shareToken", ["shareToken"]),
  fileViews: defineTable({
    attachmentId: v.id("attachments"),
    count: v.number(),
  }).index("by_attachmentId", ["attachmentId"]),

  attachments: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    parentKind: v.union(v.literal("thought"), v.literal("todo"), v.literal("file")),
    parentId: v.string(),
    folderId: v.optional(v.union(v.id("fileFolders"), v.null())),
    // Retained during R2 migration so existing Convex URLs keep working.
    storageId: v.optional(v.id("_storage")),
    r2Key: v.optional(v.string()),
    storageProvider: v.optional(v.union(v.literal("r2"), v.literal("convex"))),
    visibility: v.optional(v.union(v.literal("public"), v.literal("private"))),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    status: v.union(
      v.literal("uploaded"),
      v.literal("pendingDelete"),
      v.literal("deleted"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
    deletedAt: v.optional(v.union(v.number(), v.null())),
    expiresAt: v.optional(v.number()),
    /** The stored bytes whose text is in fileTexts, so a replaced file is read again. */
    textKey: v.optional(v.string()),
  })
    .index("by_parentKind_and_parentId", ["parentKind", "parentId"])
    .index("by_parentKind_and_parentId_and_createdAt", [
      "parentKind",
      "parentId",
      "createdAt",
    ])
    .index("by_ownerKey_and_parentKind_and_parentId_and_createdAt", [
      "ownerKey",
      "parentKind",
      "parentId",
      "createdAt",
    ])
    .index("by_ownerKey_and_storageId", ["ownerKey", "storageId"])
    .index("by_storageId", ["storageId"])
    .index("by_r2Key", ["r2Key"])
    .index("by_ownerKey_and_status_and_createdAt", ["ownerKey", "status", "createdAt"])
    .index("by_ownerKey_and_visibility_and_status_and_createdAt", [
      "ownerKey", "visibility", "status", "createdAt",
    ])
    .index("by_ownerKey_and_folderId", ["ownerKey", "folderId"])
    .index("by_ownerKey_and_folderId_and_status", ["ownerKey", "folderId", "status"])
    .index("by_ownerKey_and_fileName_and_createdAt", [
      "ownerKey",
      "fileName",
      "createdAt",
    ])
    .index("by_ownerKey_and_folderId_and_fileName_and_createdAt", [
      "ownerKey", "folderId", "fileName", "createdAt",
    ])
    .index("by_ownerKey_and_createdAt", ["ownerKey", "createdAt"]),
  fileFolders: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    name: v.string(),
    slug: v.optional(v.string()),
    parentFolderId: v.optional(v.union(v.id("fileFolders"), v.null())),
    createdAt: v.number(),
    shared: v.optional(v.boolean()),
  }).index("by_ownerKey_and_name", ["ownerKey", "name"]),
  publications: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    sourceKind: v.union(v.literal("todo"), v.literal("thought")),
    sourceId: v.string(),
    target: v.literal("bri"),
    remoteId: v.string(),
    username: v.string(),
    slug: v.string(),
    title: v.string(),
    url: v.string(),
    visibility: v.union(v.literal("public"), v.literal("private")),
    status: v.union(v.literal("published"), v.literal("deleted")),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastPublishedAt: v.number(),
    deletedAt: v.optional(v.union(v.number(), v.null())),
  })
    .index("by_ownerKey_and_sourceKind_and_sourceId", [
      "ownerKey",
      "sourceKind",
      "sourceId",
    ])
    .index("by_ownerKey_and_updatedAt", ["ownerKey", "updatedAt"])
    .index("by_ownerKey_and_visibility_and_status_and_updatedAt", ["ownerKey", "visibility", "status", "updatedAt"]),
  briConnections: defineTable({
    ownerKey: v.union(v.string(), v.null()),
    encryptedApiKey: v.string(),
    iv: v.string(),
    authTag: v.string(),
    keyPrefix: v.string(),
    keyLast4: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    verifiedAt: v.number(),
    lastError: v.union(v.string(), v.null()),
  }).index("by_ownerKey", ["ownerKey"]),
  reminders: defineTable({
    ownerKey: v.optional(v.union(v.string(), v.null())),
    todoId: v.string(),
    kind: v.literal("timeBlockPrestart"),
    channel: v.literal("server"),
    title: v.string(),
    scheduledFor: v.number(),
    timeBlockStart: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("cancelled"),
      v.literal("failed"),
    ),
    schedulerId: v.optional(v.union(v.id("_scheduled_functions"), v.null())),
    createdAt: v.number(),
    updatedAt: v.number(),
    deliveredAt: v.optional(v.union(v.number(), v.null())),
    cancelledAt: v.optional(v.union(v.number(), v.null())),
    lastError: v.optional(v.union(v.string(), v.null())),
  })
    .index("by_ownerKey_and_todoId_and_kind_and_status", [
      "ownerKey",
      "todoId",
      "kind",
      "status",
    ])
    .index("by_status_and_scheduledFor", ["status", "scheduledFor"])
    .index("by_ownerKey_and_status_and_scheduledFor", [
      "ownerKey",
      "status",
      "scheduledFor",
    ]),
  // Legacy AI table kept until its rows are deleted; no code reads or writes it.
  memories: defineTable({
    key: v.string(),
    kind: v.union(v.literal("profile"), v.literal("run")),
    content: v.string(),
    runExternalId: v.union(v.string(), v.null()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_kind_and_updatedAt", ["kind", "updatedAt"])
    .index("by_updatedAt", ["updatedAt"]),
});
