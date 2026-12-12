import type {
  AttachmentParentKind,
  AttachmentRecord,
  BriConnectionRecord,
  PublicationRecord,
  TodoItem,
  SyncThoughtInput,
  ThoughtRecord,
  TodoPriority,
  TodoRecurrence,
  TodoStatus,
} from "@/lib/types";

type ApiErrorPayload = { error?: string };
type RequestJsonOptions = {
  timeoutMs?: number;
};

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const UNAUTHORIZED_EVENT_NAME = "ibx:unauthorized";
export const NETWORK_STATUS_EVENT_NAME = "ibx:network-status";

function parseRetryAfterSeconds(retryAfterHeader: string | null) {
  if (!retryAfterHeader) {
    return undefined;
  }

  const asSeconds = Number.parseInt(retryAfterHeader, 10);
  if (Number.isFinite(asSeconds) && asSeconds > 0) {
    return asSeconds;
  }

  const asDate = Date.parse(retryAfterHeader);
  if (!Number.isFinite(asDate)) {
    return undefined;
  }

  const diffSeconds = Math.ceil((asDate - Date.now()) / 1000);
  return diffSeconds > 0 ? diffSeconds : undefined;
}

function emitUnauthorizedEvent(message?: string) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(UNAUTHORIZED_EVENT_NAME, {
      detail: {
        message,
      },
    }),
  );
}

function emitNetworkStatusEvent(online: boolean) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(NETWORK_STATUS_EVENT_NAME, {
      detail: { online },
    }),
  );
}

function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  isNetworkError: boolean;
  isTimeout: boolean;

  constructor(
    message: string,
    status: number,
    options: {
      retryAfterSeconds?: number;
      isNetworkError?: boolean;
      isTimeout?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.isNetworkError = options.isNetworkError ?? false;
    this.isTimeout = options.isTimeout ?? false;
  }
}

async function requestJson<T>(
  input: string,
  init?: RequestInit,
  options: RequestJsonOptions = {},
) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => {
    timeoutController.abort("timeout");
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetch(input, {
      credentials: "include",
      ...init,
      signal: timeoutController.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    emitNetworkStatusEvent(false);
    const timedOut = timeoutController.signal.aborted;
    if (timedOut) {
      throw new ApiError("Request timed out. Please try again.", 0, {
        isNetworkError: true,
        isTimeout: true,
      });
    }

    throw new ApiError(
      "Network error. Check your connection and try again.",
      0,
      { isNetworkError: true },
    );
  } finally {
    clearTimeout(timeoutId);
  }

  const retryAfterSeconds = parseRetryAfterSeconds(
    response.headers.get("retry-after"),
  );
  emitNetworkStatusEvent(true);
  const json = (await response.json().catch(() => ({}))) as T & ApiErrorPayload;

  if (!response.ok) {
    if (response.status === 401) {
      emitUnauthorizedEvent(json.error);
    }

    throw new ApiError(json.error || "Request failed.", response.status, {
      retryAfterSeconds,
    });
  }

  return json as T;
}

export const apiClient = {
  async login(password: string) {
    return requestJson<{ ok: true }>("/api/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  },

  async logout() {
    return requestJson<{ ok: true }>("/api/logout", { method: "POST" });
  },

  async session() {
    return requestJson<{ authenticated: boolean; expiresAt: number | null }>(
      "/api/session",
      { method: "GET" },
    );
  },

  async listThoughts() {
    return requestJson<{ thoughts: ThoughtRecord[] }>("/api/thoughts", {
      method: "GET",
    });
  },

  async syncThoughts(thoughts: SyncThoughtInput[]) {
    return requestJson<{ thoughts: ThoughtRecord[] }>("/api/thoughts/sync", {
      method: "POST",
      body: JSON.stringify({ thoughts }),
    });
  },

  async listTodos(externalId: string) {
    const today = getLocalDateKey();
    return requestJson<{ todos: TodoItem[] }>(`/api/thoughts/${externalId}/todos?today=${today}`, {
      method: "GET",
    });
  },

  async createTodo(externalId: string, title: string, notes: string | null) {
    return requestJson<{ ok: true }>(`/api/thoughts/${externalId}/todos`, {
      method: "POST",
      body: JSON.stringify({ title, notes }),
    });
  },

  async createManualTodo(title: string) {
    return requestJson<{ ok: true; id: string; thoughtId: string }>("/api/todos", {
      method: "POST",
      body: JSON.stringify({ title, priority: 1 }),
    });
  },

  async listAllTodos() {
    const today = getLocalDateKey();
    return requestJson<{ todos: TodoItem[] }>(`/api/todos?today=${today}`, {
      method: "GET",
    });
  },

  async getTodo(todoId: string) {
    return requestJson<{ todo: TodoItem }>(`/api/todos/${todoId}`, {
      method: "GET",
    });
  },

  async syncPush(input: {
    clientId: string;
    ops: Array<{
      opId: string;
      clientId: string;
      entityType: "todo";
      entityId: string;
      operation: "create" | "update" | "delete" | "toggle";
      baseVersion?: number | null;
      createdAt: number;
      payload: Record<string, unknown>;
    }>;
  }) {
    return requestJson<{
      accepted: Array<{
        opId: string;
        entityId: string;
        serverId: string | null;
        status: "accepted" | "rejected" | "conflict";
        message: string | null;
      }>;
      rejected: Array<{ opId: string; entityId: string; message: string }>;
      conflicts: Array<{
        opId: string;
        entityId: string;
        serverId: string;
        message: string;
        serverVersion: number;
      }>;
      serverNow: number;
    }>("/api/sync", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async syncPull(since: number | null) {
    const query = since === null ? "" : `?since=${encodeURIComponent(String(since))}`;
    return requestJson<{ todos: TodoItem[]; serverNow: number }>(`/api/sync${query}`, {
      method: "GET",
    });
  },

  async listApiKeys() {
    return requestJson<{
      keys: Array<{
        id: string;
        name: string;
        prefix: string;
        last4: string;
        permission: "read" | "write" | "both";
        createdAt: number;
      }>;
    }>("/api/api-keys", {
      method: "GET",
    });
  },

  async createApiKey(name: string, permission: "read" | "write" | "both" = "both") {
    return requestJson<{
      ok: true;
      apiKey: string;
      key: {
        id: string;
        name: string;
        prefix: string;
        last4: string;
        permission: "read" | "write" | "both";
      };
    }>("/api/api-keys", {
      method: "POST",
      body: JSON.stringify({ name, permission }),
    });
  },

  async revokeApiKey(keyId: string) {
    return requestJson<{ ok: true }>(`/api/api-keys/${keyId}`, {
      method: "DELETE",
    });
  },

  async getCalendarFeedStatus() {
    return requestJson<{
      activeFeed: {
        id: string;
        name: string;
        prefix: string;
        last4: string;
        createdAt: number;
      } | null;
    }>("/api/calendar/feed-token", {
      method: "GET",
    });
  },

  async rotateCalendarFeedToken() {
    return requestJson<{
      ok: true;
      feedUrl: string;
      feed: {
        id: string;
        name: string;
        prefix: string;
        last4: string;
        createdAt: number;
      };
    }>("/api/calendar/feed-token", {
      method: "POST",
      body: JSON.stringify({}),
    });
  },

  async getBriConnection() {
    return requestJson<{
      connection: BriConnectionRecord | null;
      configured: boolean;
      encryptionReady: boolean;
    }>("/api/bri/connection", {
      method: "GET",
    });
  },

  async saveBriConnection(apiKey: string) {
    return requestJson<{ ok: true; connection: BriConnectionRecord }>(
      "/api/bri/connection",
      {
        method: "POST",
        body: JSON.stringify({ apiKey }),
      },
    );
  },

  async deleteBriConnection() {
    return requestJson<{ ok: true }>("/api/bri/connection", {
      method: "DELETE",
    });
  },

  async updateTodo(
    todoId: string,
    payload: {
      status?: TodoStatus;
      dueDate?: string | null;
      estimatedHours?: number | null;
      timeBlockStart?: number | null;
      recurrence?: TodoRecurrence;
      priority?: TodoPriority;
      title?: string;
      notes?: string | null;
      notesJson?: unknown;
      notesHtml?: string | null;
    },
  ) {
    return requestJson<{ ok: true }>(`/api/todos/${todoId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async deleteTodo(todoId: string) {
    return requestJson<{ ok: true }>(`/api/todos/${todoId}`, {
      method: "DELETE",
    });
  },

  async renameFile(fileId: string, fileName: string) {
    return requestJson<
      | { ok: true; id: string; fileName: string; url: string; publicUrl: string | null }
      | { ok: true; id: string; fileName: string; url: null; publicUrl: null; type: "folder" }
    >(
      `/api/files/${encodeURIComponent(fileId)}`,
      { method: "PATCH", body: JSON.stringify({ fileName }) },
    );
  },

  async listAttachments(parentKind: AttachmentParentKind, parentId: string) {
    const query = new URLSearchParams({ parentKind, parentId });
    return requestJson<{ attachments: AttachmentRecord[] }>(
      `/api/attachments?${query.toString()}`,
      { method: "GET" },
    );
  },

  async createAttachment(input: {
    parentKind: AttachmentParentKind;
    parentId: string;
    storageId: string;
    fileName: string;
    contentType: string;
    size: number;
  }) {
    return requestJson<{ ok: true; id: string; fileName: string; url: string }>("/api/attachments", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async createAttachmentUploadUrl() {
    return requestJson<{
      uploadUrl: string;
      limits: { maxBytes: number; allowedContentTypes: string[] };
    }>("/api/attachments/upload-url", {
      method: "POST",
      body: JSON.stringify({}),
    });
  },

  async getAttachmentUrl(attachmentId: string) {
    return requestJson<{ url: string }>(`/api/attachments/${attachmentId}/url`, {
      method: "GET",
    });
  },

  async deleteAttachment(attachmentId: string) {
    return requestJson<{ ok: true }>(`/api/attachments/${attachmentId}`, {
      method: "DELETE",
    });
  },

  async uploadAttachmentFile(input: {
    parentKind: AttachmentParentKind | "file";
    parentId: string;
    folderId?: string;
    /** Upload new contents for this file instead of creating one. */
    replaceId?: string;
    file: File;
    visibility?: "public" | "private";
    onProgress?: (fraction: number) => void;
    /** Awaited after the upload URL is signed and before any bytes are sent. */
    beforeSend?: () => Promise<void>;
  }) {
    const contentType = input.file.type || "application/octet-stream";
    const metadata = { parentKind: input.parentKind, parentId: input.parentId, ...(input.folderId ? { folderId: input.folderId } : {}),
      fileName: input.file.name, contentType, size: input.file.size, ...(input.visibility ? { visibility: input.visibility } : {}), ...(input.replaceId ? { replaceId: input.replaceId } : {}) };
    const { uploadUrl, limits, method, headers, uploadToken } = await requestJson<{
      uploadUrl: string; limits: { maxBytes: number; allowedContentTypes: string[] };
      method: "PUT"; headers: Record<string, string>; uploadToken: string;
    }>("/api/attachments/upload-url", { method: "POST", body: JSON.stringify(metadata) });
    if (input.file.size <= 0 || input.file.size > limits.maxBytes) {
      throw new ApiError(`Attachment must be between 1 byte and ${limits.maxBytes / 1024 / 1024} MB.`, 400);
    }

    if (!limits.allowedContentTypes.includes(contentType)) {
      throw new ApiError("This attachment file type is not supported.", 400);
    }
    await input.beforeSend?.();
    if (input.onProgress) {
      const onProgress = input.onProgress;
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, uploadUrl);
        for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
        xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve()
          : reject(new ApiError("Attachment upload failed.", xhr.status || 500));
        xhr.onerror = () => reject(new ApiError("Attachment upload failed.", 500));
        xhr.send(input.file);
      });
    } else {
      const uploadResponse = await fetch(uploadUrl, {
        method,
        headers,
        body: input.file,
      });
      if (!uploadResponse.ok) {
        throw new ApiError("Attachment upload failed.", uploadResponse.status || 500);
      }
    }

    return requestJson<{ ok: true; id: string; fileName: string; url: string; publicUrl: string | null; visibility: "public" | "private" }>("/api/attachments", {
      method: "POST", body: JSON.stringify({ uploadToken }),
    });
  },

  async getPublication(sourceKind: "todo" | "thought", sourceId: string) {
    const query = new URLSearchParams({ sourceKind, sourceId });
    return requestJson<{ publication: PublicationRecord | null }>(
      `/api/publications/bri?${query.toString()}`,
      { method: "GET" },
    );
  },

  async publishToBri(input: {
    sourceKind: "todo" | "thought";
    sourceId: string;
    title: string;
    notes: string | null;
    notesJson?: unknown;
    visibility?: "public" | "private";
  }) {
    return requestJson<{
      ok: true;
      publication: PublicationRecord;
    }>("/api/publications/bri", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async unpublishFromBri(sourceKind: "todo" | "thought", sourceId: string) {
    const query = new URLSearchParams({ sourceKind, sourceId });
    return requestJson<{ ok: true }>(
      `/api/publications/bri?${query.toString()}`,
      { method: "DELETE" },
    );
  },
};
