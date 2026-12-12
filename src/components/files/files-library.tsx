"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { apiClient } from "@/lib/apiClient";
import { ATTACHMENT_CONTENT_TYPES } from "@/lib/attachment-policy";
import { buildAttachmentViewUrl } from "@/lib/attachment-url";
import { loadSort, nextSort, saveSort, sortFiles, sortFolders, type FileSort, type FileSortKey } from "@/lib/file-sort";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Toaster } from "@/components/ui/sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TrashTable, type TrashedFile } from "./trash-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilesShell } from "./files-shell";
import { fileTypeLabel, safeFileUrl, uploadError } from "./file-utils";
import type { FileRecord, FilesPage, FolderRecord } from "./types";

type UploadItem = { id: number; name: string; progress: number; status: "uploading" | "done" | "error"; error?: string };
// Browsers open at most six HTTP/1.1 connections to the storage host.
const UPLOAD_CONCURRENCY = 6;

const sortableColumns: { key: FileSortKey; width: string }[] = [
  { key: "name", width: "w-[24%]" }, { key: "type", width: "w-[7%]" }, { key: "modified", width: "w-[8%]" }, { key: "public", width: "w-[11%]" }, { key: "views", width: "w-[6%]" },
];

const FILTERS = ["all", "public", "private", "trash"] as const;
type Filter = typeof FILTERS[number];
const PAGE_SIZE = 25;
const DAY = 24 * 60 * 60_000;

/** A pasted screenshot arrives as "image.png", which would pile up as image-2, image-3. */
function namePasted(file: File) {
  if (!/^image\.\w+$/.test(file.name)) return file;
  const stamp = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");
  return new File([file], `screenshot-${stamp}.${file.name.split(".").pop()}`, { type: file.type });
}

const permanentLink = (id: string) => `${window.location.origin}/f/${id}`;

async function copyLink(link: string, message = "Link copied.") {
  try {
    await navigator.clipboard.writeText(link);
    toast.success(message);
  } catch {
    // Some browsers refuse the clipboard once an upload has finished; the toast button is a fresh click.
    toast(link, { duration: 15_000, action: { label: "copy", onClick: () => void navigator.clipboard.writeText(link) } });
  }
}

const jsonBody = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

type PendingDelete = { files: string[]; folders: FolderRecord[]; label: string; forever?: boolean };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (response.status === 401) {
    window.location.assign("/");
    throw new Error("Your session expired. Please sign in again.");
  }
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Could not update files.");
  return body;
}

export function FilesLibrary({ terminalStorageKey }: { terminalStorageKey: string }) {
  const [page, setPage] = useState<FilesPage | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<FileSort>(loadSort);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [newFolder, setNewFolder] = useState("");
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [preview, setPreview] = useState<FileRecord | null>(null);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [editingFileName, setEditingFileName] = useState("");
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState("");
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pageIndex, setPageIndex] = useState(0);
  const [trash, setTrash] = useState<TrashedFile[] | null>(null);
  const replacing = useRef<FileRecord | null>(null);
  const replacePicker = useRef<HTMLInputElement>(null);
  const uploadId = useRef(0);
  const folderRef = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const operation = useRef(false);
  const cancelRename = useRef(false);

  const loadAllFiles = useCallback(async () => {
    let result = await request<FilesPage>("/api/files");
    const files = new Map(result.files.map((file) => [file.id, file]));
    const cursors = new Set<string>();
    while (!result.isDone && result.cursor && !cursors.has(result.cursor)) {
      cursors.add(result.cursor);
      result = await request<FilesPage>(`/api/files?cursor=${encodeURIComponent(result.cursor)}`);
      for (const file of result.files) files.set(file.id, file);
    }
    return { ...result, files: [...files.values()] };
  }, []);

  const refresh = useCallback(async () => {
    setPage(await loadAllFiles());
    setError(null);
  }, [loadAllFiles]);

  const navigateFolder = useCallback((folderId: string | null, replace = false) => {
    setCurrentFolderId(folderId);
    setSelected(new Set());
    setPageIndex(0);
    const url = new URL(window.location.href);
    if (folderId) url.searchParams.set("folder", folderId);
    else url.searchParams.delete("folder");
    window.history[replace ? "replaceState" : "pushState"](window.history.state, "", url);
  }, []);

  useEffect(() => {
    let active = true;
    const syncFolderFromUrl = () => setCurrentFolderId(new URLSearchParams(window.location.search).get("folder"));
    syncFolderFromUrl();
    window.addEventListener("popstate", syncFolderFromUrl);
    loadAllFiles().then((result) => {
      if (active) setPage(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load files.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; window.removeEventListener("popstate", syncFolderFromUrl); };
  }, [loadAllFiles]);

  async function run(action: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    try {
      await action();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Something went wrong.";
      setError(message);
      toast.error(message);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  useEffect(() => { folderRef.current = currentFolderId; }, [currentFolderId]);

  const uploadFiles = useCallback(async (list: File[]) => {
    const uploaded: string[] = [];
    if (list.length === 0) return uploaded;
    const folderId = folderRef.current;
    const queue: { id: number; file: File }[] = [];
    const items: UploadItem[] = [];
    for (const file of list) {
      const id = ++uploadId.current;
      const invalid = uploadError(file);
      items.push({ id, name: file.name, progress: 0, status: invalid ? "error" : "uploading", error: invalid ?? undefined });
      if (!invalid) queue.push({ id, file });
    }
    setUploads((current) => [...current, ...items]);
    const patch = (id: number, change: Partial<UploadItem>) =>
      setUploads((current) => current.map((item) => item.id === id ? { ...item, ...change } : item));
    // Hold the first wave until every upload URL is signed. Once one transfer fills the uplink,
    // new connections stall behind it and the files upload one after another.
    const firstWave = Math.min(UPLOAD_CONCURRENCY, queue.length);
    let waiting = firstWave;
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    const arrive = () => { if (--waiting === 0) release(); };
    async function worker() {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { id, file } = next;
        let arrived = false;
        const beforeSend = () => { arrived = true; arrive(); return released; };
        try {
          const saved = await apiClient.uploadAttachmentFile({
            parentKind: "file", parentId: "library", ...(folderId ? { folderId } : {}), file, visibility: "public",
            onProgress: (fraction) => patch(id, { progress: fraction }), beforeSend,
          });
          uploaded.push(saved.id);
          patch(id, { progress: 1, status: "done" });
        } catch (cause) {
          if (!arrived) arrive();
          patch(id, { status: "error", error: cause instanceof Error ? cause.message : "Upload failed." });
        }
      }
    }
    await Promise.all(Array.from({ length: firstWave }, worker));
    try { setPage(await loadAllFiles()); } catch { /* list refreshes on next load */ }
    setTimeout(() => setUploads((current) => current.filter((item) => item.status === "uploading" || item.status === "error")), 3000);
    return uploaded;
  }, [loadAllFiles]);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      void uploadFiles(files.map(namePasted)).then((ids) => {
        if (ids.length > 0) void copyLink(ids.map(permanentLink).join("\n"), "Uploaded. Link copied.");
      });
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [uploadFiles]);

  const loadTrash = useCallback(async () => {
    setTrash((await request<{ files: TrashedFile[] }>("/api/files/trash")).files);
  }, []);

  function changeFilter(next: Filter) {
    setFilter(next);
    setSelected(new Set());
    setPageIndex(0);
    if (next === "trash") { setTrash(null); void run(loadTrash); }
  }

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const toggleAll = (ids: string[]) => setSelected((current) => {
    const next = new Set(current);
    const all = ids.every((id) => next.has(id));
    for (const id of ids) { if (all) next.delete(id); else next.add(id); }
    return next;
  });

  /** Runs one request per item, four at a time, and reports how many failed. */
  async function each<T>(items: T[], action: (item: T) => Promise<unknown>) {
    let failed = 0;
    let message = "";
    for (let index = 0; index < items.length; index += 4) {
      for (const result of await Promise.allSettled(items.slice(index, index + 4).map(action))) {
        if (result.status === "rejected") { failed += 1; message = result.reason instanceof Error ? result.reason.message : ""; }
      }
    }
    if (failed > 0) throw new Error(`${failed} of ${items.length} failed. ${message}`.trim());
  }

  const patchItem = (id: string, body: unknown) => request(`/api/files/${encodeURIComponent(id)}`, jsonBody("PATCH", body));

  function bulk(action: () => Promise<void>, done: string) {
    void run(async () => {
      try {
        await action();
        setSelected(new Set());
        toast.success(done);
      } finally {
        await refresh();
      }
    });
  }

  function setExpiry(file: FileRecord, days: number | null) {
    void run(async () => {
      await patchItem(file.id, { expiresAt: days === null ? null : Date.now() + days * DAY });
      await refresh();
      toast.success(days === null ? "Link no longer expires." : `Link turns private in ${days} day${days === 1 ? "" : "s"}.`);
    });
  }

  function shareFolder(folder: FolderRecord, shared: boolean) {
    void run(async () => {
      await patchItem(folder.id, { shared });
      await refresh();
      if (shared) await copyLink(`${window.location.origin}/s/${folder.id}`, "Folder link copied. It lists the public files in this folder.");
      else toast.success("Folder link turned off.");
    });
  }

  async function replaceFile(next: File) {
    const file = replacing.current;
    replacing.current = null;
    if (!file) return;
    if (next.type !== file.contentType) { toast.error(`Choose another ${fileTypeLabel(file.contentType)} file, the same type as ${file.fileName}.`); return; }
    const id = ++uploadId.current;
    setUploads((current) => [...current, { id, name: file.fileName, progress: 0, status: "uploading" }]);
    const patch = (change: Partial<UploadItem>) => setUploads((current) => current.map((item) => item.id === id ? { ...item, ...change } : item));
    try {
      await apiClient.uploadAttachmentFile({ parentKind: file.parentKind, parentId: file.parentId, replaceId: file.id, file: next, onProgress: (fraction) => patch({ progress: fraction }) });
      setUploads((current) => current.filter((item) => item.id !== id));
      toast.success("File replaced. Same link; the old version is in trash.");
      await refresh();
    } catch (cause) {
      patch({ status: "error", error: cause instanceof Error ? cause.message : "Upload failed." });
    }
  }

  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); depth += 1; setDragging(true); };
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    const leave = (event: DragEvent) => { if (!hasFiles(event)) return; depth = Math.max(0, depth - 1); if (depth === 0) setDragging(false); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      void uploadFiles(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [uploadFiles]);

  async function changeVisibility(file: FileRecord, isPublic: boolean) {
    const visibility = isPublic ? "public" : "private";
    await request(`/api/files/${encodeURIComponent(file.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visibility }),
    });
    // Hide revoked public links immediately, even if the subsequent refresh fails.
    setPage((current) => current && ({ ...current, files: current.files.map((item) => item.id === file.id
      ? { ...item, visibility, publicUrl: null } : item) }));
    toast.success(isPublic ? "File is public. Anyone with the link can access it." : "File is private.");
    await refresh();
  }

  async function moveFile(file: FileRecord, folderId: string | null) {
    const result = await request<{ folderId: string | null; publicUrl: string | null }>(`/api/files/${encodeURIComponent(file.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId }),
    });
    setPage((current) => current && ({ ...current, files: current.files.map((item) => item.id === file.id
      ? { ...item, folderId: result.folderId, publicUrl: result.publicUrl } : item) }));
    toast.success(folderId ? "File moved." : "File moved to drive.");
  }

  function startRename(file: FileRecord) {
    cancelRename.current = false;
    setEditingFileId(file.id);
    setEditingFileName(file.fileName);
  }

  function saveFileName(file: FileRecord) {
    if (cancelRename.current) {
      cancelRename.current = false;
      return;
    }
    const fileName = editingFileName.trim();
    if (!fileName) {
      toast.error("File name is required.");
      setEditingFileName(file.fileName);
      return;
    }
    if (fileName === file.fileName) {
      setEditingFileId(null);
      return;
    }
    void run(async () => {
      const result = await apiClient.renameFile(file.id, fileName);
      if (!("type" in result && result.type === "folder")) {
        setPage((current) => current && ({ ...current, files: current.files.map((item) => item.id === file.id
          ? { ...item, fileName: result.fileName, url: result.url ?? item.url, publicUrl: result.publicUrl } : item) }));
      }
      setEditingFileId(null);
      toast.success(`Renamed to ${result.fileName}.`);
    });
  }

  function startFolderRename(folder: FilesPage["folders"][number]) {
    cancelRename.current = false;
    setEditingFolderId(folder.id);
    setEditingFolderName(folder.name);
  }

  function saveFolderName(folder: FilesPage["folders"][number]) {
    if (cancelRename.current) { cancelRename.current = false; return; }
    const name = editingFolderName.trim();
    if (!name) { toast.error("Folder name is required."); setEditingFolderName(folder.name); return; }
    if (name === folder.name) { setEditingFolderId(null); return; }
    void run(async () => {
      await apiClient.renameFile(folder.id, name);
      setEditingFolderId(null);
      await refresh();
      toast.success(`Renamed folder to ${name}.`);
    });
  }

  function openPreview(file: FileRecord) {
    if (safeFileUrl(buildAttachmentViewUrl(file.id, file.publicUrl))) setPreview(file);
    else toast.error("Could not open this file.");
  }

  const query = search.trim().toLowerCase();
  const inTrash = filter === "trash";
  const matchingFolders = sortFolders(query || filter !== "all" ? [] : page?.folders.filter((folder) => folder.parentFolderId === currentFolderId) ?? [], sort);
  const matchingFiles = sortFiles(page?.files.filter((file) => (query || (file.folderId ?? null) === currentFolderId) &&
    (filter === "all" || file.visibility === filter) &&
    `${file.fileName} ${fileTypeLabel(file.contentType)} ${file.contentType}`.toLowerCase().includes(query)) ?? [], sort, (file) => fileTypeLabel(file.contentType));
  const matchingTrash = (trash ?? []).filter((file) => file.fileName.toLowerCase().includes(query));
  const total = inTrash ? matchingTrash.length : matchingFolders.length + matchingFiles.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageAt = Math.min(pageIndex, pageCount - 1);
  const from = pageAt * PAGE_SIZE;
  const visibleFolders = matchingFolders.slice(from, from + PAGE_SIZE);
  const visibleFiles = matchingFiles.slice(Math.max(0, from - matchingFolders.length), Math.max(0, from + PAGE_SIZE - matchingFolders.length));
  const visibleTrash = matchingTrash.slice(from, from + PAGE_SIZE);
  const pageIds = [...visibleFolders, ...visibleFiles].map((item) => item.id);
  const selectedFiles = inTrash ? [] : (page?.files ?? []).filter((file) => selected.has(file.id));
  const selectedFolders = inTrash ? [] : (page?.folders ?? []).filter((folder) => selected.has(folder.id));
  const selectedCount = inTrash ? matchingTrash.filter((file) => selected.has(file.id)).length : selectedFiles.length + selectedFolders.length;
  const loadingRows = loading || (inTrash && trash === null);
  const folderById = new Map((page?.folders ?? []).map((folder) => [folder.id, folder]));
  const breadcrumbs: FilesPage["folders"] = [];
  for (let id = currentFolderId; id;) {
    const folder = folderById.get(id);
    if (!folder) break;
    breadcrumbs.unshift(folder);
    id = folder.parentFolderId;
  }
  const folderOptions = [
    { id: "root", label: "drive" },
    ...(page?.folders ?? []).map((folder) => ({ id: folder.id, label: folder.path.join("/") || folder.name })),
  ];
  const moveOptions = (folders: FolderRecord[]) => folderOptions.filter((option) =>
    !folders.some((folder) => { const path = folder.path.join("/"); return option.label === path || option.label.startsWith(`${path}/`); }));
  const previewUrl = preview ? safeFileUrl(buildAttachmentViewUrl(preview.id, preview.publicUrl)) : null;

  return (
    <>
      <FilesShell username={page?.username ?? null} terminalStorageKey={terminalStorageKey}>
        <input ref={picker} className="sr-only" tabIndex={-1} aria-label="Choose files to upload" type="file" multiple
          accept={ATTACHMENT_CONTENT_TYPES.join(",")} disabled={loading}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void uploadFiles(files);
          }} />
        <input ref={replacePicker} className="sr-only" tabIndex={-1} aria-label="Choose a replacement file" type="file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void replaceFile(file);
          }} />
        <div className="flex flex-wrap items-center justify-between gap-3" aria-label="File folders">
          <nav aria-label="Folder location" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
            <button type="button" className="text-sm text-foreground hover:underline" onClick={() => navigateFolder(null)}>drive</button>
            {breadcrumbs.map((folder) => <span key={folder.id} className="flex items-center gap-1">
              <span aria-hidden="true" className="text-muted-foreground">/</span>
              <Button size="sm" variant={folder.id === currentFolderId ? "secondary" : "ghost"} onClick={() => navigateFolder(folder.id)}>{folder.name}</Button>
            </span>)}
          </nav>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
            <Button variant="default" disabled={loading} onClick={() => picker.current?.click()}>upload files</Button>
            <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const { folder } = await request<{ folder: { id: string; name: string } }>("/api/files", {
                  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: newFolder, parentFolderId: currentFolderId }),
                });
                setNewFolder("");
                navigateFolder(folder.id);
                await refresh();
                toast.success("Folder created.");
              });
            }}>
              <Input aria-label="New folder name" placeholder="new folder" maxLength={64} value={newFolder}
                onChange={(event) => setNewFolder(event.target.value)} disabled={busy} className="h-8 w-24 min-w-0 flex-1 rounded-none sm:w-36 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" />
              <Button type="submit" variant="secondary" disabled={busy || !newFolder.trim()}>create</Button>
            </form>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-48 flex-1 items-center gap-2">
            <span aria-hidden="true" className="font-mono text-sm text-muted-foreground">&gt;</span>
            <Input id="files-search" type="search" aria-label="Search files" placeholder="search files" value={search} onChange={(event) => { setSearch(event.target.value); setPageIndex(0); }} className="h-8 min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" />
          </div>
          <ToggleGroup value={[filter]} onValueChange={(value) => { if (value[0]) changeFilter(value[0] as Filter); }} variant="outline" size="sm" spacing={0} aria-label="Show">
            {FILTERS.map((item) => <ToggleGroupItem key={item} value={item}>{item}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        {uploads.length > 0 && <ul aria-label="Uploads" className="flex flex-col gap-2 text-xs">
          {uploads.map((item) => <li key={item.id} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">{item.name}</span>
              <span className={item.status === "error" ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>
                {item.status === "error" ? item.error : item.status === "done" ? "public" : `${Math.round(item.progress * 100)}%`}
              </span>
            </div>
            <div role="progressbar" aria-label={`Uploading ${item.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)} className="h-1 w-full bg-border">
              <div className={item.status === "error" ? "h-full bg-destructive" : "h-full bg-foreground transition-[width]"} style={{ width: `${item.status === "error" ? 100 : item.progress * 100}%` }} />
            </div>
          </li>)}
        </ul>}
        {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          <p>{error}</p><Button variant="outline" size="sm" disabled={busy} onClick={() => void run(refresh)}>retry</Button>
        </div>}
        <div className="-mx-4 flex min-w-0 flex-col border-t border-border md:-mx-6">
        <div role="toolbar" aria-label="Selected items" className="flex flex-wrap items-center gap-2 px-4 py-2 md:px-6">
          <span className="mr-auto text-xs text-muted-foreground">{selectedCount} selected</span>
          {inTrash ? <>
            <Button variant="outline" size="sm" disabled={busy || selectedCount === 0} onClick={() => bulk(async () => { await each([...selected], (id) => patchItem(id, { restore: true })); await loadTrash(); }, "Restored.")}>restore</Button>
            <Button variant="destructive" size="sm" disabled={busy || selectedCount === 0} onClick={() => setPendingDelete({ files: [...selected], folders: [], label: `${selectedCount} item${selectedCount === 1 ? "" : "s"}`, forever: true })}>delete forever</Button>
          </> : <>
            <Combobox items={moveOptions(selectedFolders)} value={null as { id: string; label: string } | null} itemToStringValue={(option) => option.label}
              onValueChange={(option) => { if (!option) return; const target = option.id === "root" ? null : option.id; bulk(async () => {
                await each(selectedFolders, (folder) => patchItem(folder.id, { parentFolderId: target }));
                await each(selectedFiles, (file) => patchItem(file.id, { folderId: target }));
              }, "Moved."); }}>
              <ComboboxInput aria-label="Move selected to folder" placeholder="move to…" disabled={busy || selectedCount === 0} className="h-8 w-40 border border-border bg-background" />
              <ComboboxContent className="min-w-44 border border-border"><ComboboxEmpty>No folders found.</ComboboxEmpty><ComboboxList>{(option) => <ComboboxItem className="whitespace-nowrap" key={option.id} value={option}>{option.label}</ComboboxItem>}</ComboboxList></ComboboxContent>
            </Combobox>
            {(["public", "private"] as const).map((visibility) => <Button key={visibility} variant="outline" size="sm" disabled={busy || selectedFiles.length === 0}
              onClick={() => bulk(() => each(selectedFiles, (file) => patchItem(file.id, { visibility })), `Made ${visibility}.`)}>make {visibility}</Button>)}
            <Button variant="destructive" size="sm" disabled={busy || selectedCount === 0} onClick={() => setPendingDelete({ files: selectedFiles.map((file) => file.id), folders: selectedFolders, label: `${selectedCount} item${selectedCount === 1 ? "" : "s"}` })}>delete</Button>
          </>}
          <Button variant="ghost" size="sm" disabled={selectedCount === 0} onClick={() => setSelected(new Set())}>clear</Button>
        </div>
        {loadingRows ? <div className="flex flex-col gap-3 px-4 md:px-6" aria-hidden><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
          : total === 0 ? <Empty><EmptyHeader><EmptyTitle>{error ? "Files unavailable" : query ? "No matching loaded files" : inTrash ? "Trash is empty" : filter !== "all" ? `No ${filter} files here` : "No files yet"}</EmptyTitle>
            <EmptyDescription>{query ? "Try another search." : inTrash ? "Deleted files stay here for 30 days." : "Upload, drop or paste a file. Todo and thought attachments appear here too."}</EmptyDescription></EmptyHeader></Empty>
          : <div className="min-w-0 overflow-x-auto">
            {inTrash ? <TrashTable files={visibleTrash} selected={selected} busy={busy} onToggle={toggle} onToggleAll={toggleAll}
              onRestore={(ids) => bulk(async () => { await each(ids, (id) => patchItem(id, { restore: true })); await loadTrash(); }, "Restored.")}
              onPurge={(ids) => setPendingDelete({ files: ids, folders: [], label: trash?.find((file) => file.id === ids[0])?.fileName ?? "file", forever: true })} />
            : <Table aria-label="Files" aria-busy={busy} className="min-w-[1180px] table-fixed border-b border-border">
            <TableHeader><TableRow>
              <TableHead className="w-12 pl-4 md:pl-6"><Checkbox aria-label="Select all on this page" checked={pageIds.length > 0 && pageIds.every((id) => selected.has(id))} onCheckedChange={() => toggleAll(pageIds)} /></TableHead>
              {sortableColumns.map(({ key, width }) => <TableHead key={key} className={`${width} text-xs font-normal text-muted-foreground`}
                aria-sort={sort?.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                <button type="button" className={`flex w-full items-center gap-1 text-left hover:text-foreground ${sort?.key === key ? "text-foreground" : ""}`} onClick={() => { const next = nextSort(sort, key); setSort(next); saveSort(next); }}>
                  {key}<span aria-hidden="true" className="w-3 font-mono">{sort?.key === key ? (sort.direction === "asc" ? "↑" : "↓") : ""}</span>
                </button>
              </TableHead>)}
              <TableHead className="w-[42%] text-xs font-normal text-muted-foreground">actions</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {visibleFolders.map((folder) => <TableRow key={folder.id} className={dropTargetId === folder.id ? "bg-accent" : ""}
                onDragOver={(event) => { event.preventDefault(); setDropTargetId(folder.id); }} onDragLeave={() => setDropTargetId(null)}
                data-state={selected.has(folder.id) ? "selected" : undefined}
                onDrop={(event) => { event.preventDefault(); setDropTargetId(null); const id = event.dataTransfer.getData("text/plain"); const file = page?.files.find((item) => item.id === id); if (file) void run(() => moveFile(file, folder.id)); }}>
                <TableCell className="pl-4 md:pl-6"><Checkbox aria-label={`Select ${folder.name}`} checked={selected.has(folder.id)} onCheckedChange={() => toggle(folder.id)} /></TableCell>
                <TableCell className="min-w-0 max-w-0">{editingFolderId === folder.id ? <div className="flex min-w-0 items-center gap-2"><span aria-hidden="true" className="w-4 shrink-0 text-center font-mono">/</span><Input autoFocus aria-label="Rename folder" maxLength={64} value={editingFolderName} disabled={busy} onChange={(event) => setEditingFolderName(event.target.value)} onBlur={() => saveFolderName(folder)} onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                  if (event.key === "Escape") { event.preventDefault(); cancelRename.current = true; setEditingFolderName(folder.name); setEditingFolderId(null); event.currentTarget.blur(); }
                }} className="h-7 min-w-0 max-w-sm border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" /></div> : <button type="button" className="flex min-w-0 items-center gap-2 text-left hover:underline" title="Press F2 to rename" onClick={() => navigateFolder(folder.id)} onKeyDown={(event) => { if (event.key === "F2") { event.preventDefault(); startFolderRename(folder); } }}><span aria-hidden="true" className="w-4 shrink-0 text-center font-mono">/</span><span className="truncate">{folder.name}</span></button>}</TableCell>
                <TableCell><Badge variant="secondary" className="bg-secondary text-secondary-foreground dark:bg-neutral-900 dark:text-neutral-100">folder</Badge></TableCell><TableCell>—</TableCell><TableCell className="text-xs text-muted-foreground">{folder.shared ? "link shared" : "—"}</TableCell><TableCell>—</TableCell>
                <TableCell><div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => folder.shared ? void copyLink(`${window.location.origin}/s/${folder.id}`) : shareFolder(folder, true)}>{folder.shared ? "copy folder link" : "share folder"}</Button>
                  {folder.shared && <Button variant="ghost" size="sm" disabled={busy} onClick={() => shareFolder(folder, false)}>unshare</Button>}
                  <Button variant="ghost" size="sm" disabled={busy} aria-label={`Rename ${folder.name}`} onClick={() => startFolderRename(folder)}>rename</Button>
                  <Button variant="ghost" size="sm" disabled={busy} aria-label={`Delete ${folder.name}`} onClick={() => setPendingDelete({ files: [], folders: [folder], label: folder.name })}>delete</Button>
                </div></TableCell>
              </TableRow>)}
              {visibleFiles.map((file) => {
                const publicUrl = file.visibility === "public" ? safeFileUrl(file.publicUrl) : null;
                const selectedFolder = folderOptions.find((option) => option.id === (file.folderId ?? "root")) ?? folderOptions[0];
                return <TableRow key={file.id} data-state={selected.has(file.id) ? "selected" : undefined} draggable onDragStart={(event) => { event.dataTransfer.setData("text/plain", file.id); event.dataTransfer.effectAllowed = "move"; }}>
                  <TableCell className="pl-4 md:pl-6"><Checkbox aria-label={`Select ${file.fileName}`} checked={selected.has(file.id)} onCheckedChange={() => toggle(file.id)} /></TableCell>
                  <TableCell className="min-w-0 max-w-0"><div className="flex min-w-0 items-center gap-2"><span aria-hidden="true" className="w-4 shrink-0 text-center font-mono">-</span>{editingFileId === file.id ? <Input autoFocus aria-label="Rename file" maxLength={180} value={editingFileName} disabled={busy} onChange={(event) => setEditingFileName(event.target.value)} onBlur={() => saveFileName(file)} onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                    if (event.key === "Escape") { event.preventDefault(); cancelRename.current = true; setEditingFileName(file.fileName); setEditingFileId(null); event.currentTarget.blur(); }
                  }} className="h-7 min-w-0 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" /> : <button type="button" className="min-w-0 truncate text-left hover:underline" title={file.fileName} onClick={() => openPreview(file)}>{file.fileName}</button>}{file.parentKind === "todo" && <a href={`/app/todos/task--${encodeURIComponent(file.parentId)}`} className="shrink-0 text-xs text-muted-foreground underline underline-offset-2" aria-label={`Open the task ${file.fileName} came from`}>task</a>}</div></TableCell>
                  <TableCell><Badge variant="secondary" className="bg-secondary text-secondary-foreground dark:bg-neutral-900 dark:text-neutral-100">{fileTypeLabel(file.contentType)}</Badge><span className="sr-only">{file.size < 1024 * 1024 ? `${Math.ceil(file.size / 1024)} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`}</span></TableCell>
                  <TableCell><time className="whitespace-nowrap text-xs text-muted-foreground dark:text-white" dateTime={new Date(file.createdAt).toISOString()}>{new Date(file.createdAt).toLocaleDateString()}</time></TableCell>
                  <TableCell><div className="flex items-center gap-2 text-xs text-muted-foreground dark:text-white"><Switch checked={file.visibility === "public"} disabled={busy} aria-label={`Public access for ${file.fileName}`} onCheckedChange={(checked) => void run(() => changeVisibility(file, checked))} /><span>{file.visibility}{file.expiresAt ? ` · ${Math.max(1, Math.ceil((file.expiresAt - Date.now()) / DAY))}d` : ""}</span></div></TableCell>
                  <TableCell className="text-xs tabular-nums text-muted-foreground">{file.views ?? 0}</TableCell>
                  <TableCell><div className="flex items-center gap-2">
                    <Combobox items={folderOptions} value={selectedFolder} itemToStringValue={(option) => option.label}
                      onValueChange={(option) => { if (option) void run(() => moveFile(file, option.id === "root" ? null : option.id)); }}>
                      <ComboboxInput aria-label={`Move ${file.fileName} to folder`} disabled={busy} className="h-8 w-32 shrink-0 border border-border bg-background" />
                      <ComboboxContent className="min-w-44 border border-border"><ComboboxEmpty>No folders found.</ComboboxEmpty><ComboboxList>{(option) => <ComboboxItem className="whitespace-nowrap" key={option.id} value={option}>{option.label}</ComboboxItem>}</ComboboxList></ComboboxContent>
                    </Combobox>
                    {publicUrl && <Button variant="outline" size="sm" disabled={busy} onClick={() => void copyLink(permanentLink(file.id))}>copy link</Button>}
                    <Button variant="ghost" size="sm" disabled={busy} aria-label={`Rename ${file.fileName}`} onClick={() => startRename(file)}>rename</Button>
                    <Button variant="ghost" size="sm" disabled={busy} aria-label={`Delete ${file.fileName}`} onClick={() => setPendingDelete({ files: [file.id], folders: [], label: file.fileName })}>delete</Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" disabled={busy} aria-label={`More actions for ${file.fileName}`} />}>more</DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-48">
                        <DropdownMenuItem onClick={() => { replacing.current = file; if (replacePicker.current) replacePicker.current.accept = file.contentType; replacePicker.current?.click(); }}>replace file</DropdownMenuItem>
                        {publicUrl && <>
                          <DropdownMenuItem onClick={() => void copyLink(new URL(publicUrl, window.location.origin).href)}>copy path link</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {[1, 7, 30].map((days) => <DropdownMenuItem key={days} onClick={() => setExpiry(file, days)}>expire in {days} day{days === 1 ? "" : "s"}</DropdownMenuItem>)}
                          {file.expiresAt && <DropdownMenuItem onClick={() => setExpiry(file, null)}>never expire</DropdownMenuItem>}
                        </>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div></TableCell>
                </TableRow>;
              })}
            </TableBody>
            </Table>}
          </div>}
        </div>
        {!loadingRows && total > 0 && <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <p role="status" className="tabular-nums">{total} row{total === 1 ? "" : "s"}{selectedCount > 0 ? `, ${selectedCount} selected` : ""}{busy ? " · working…" : ""}</p>
          <div className="flex items-center gap-2">
            <span className="tabular-nums">page {pageAt + 1} of {pageCount}</span>
            <Button variant="ghost" size="sm" disabled={pageAt === 0} onClick={() => setPageIndex(pageAt - 1)}>prev</Button>
            <Button variant="ghost" size="sm" disabled={pageAt >= pageCount - 1} onClick={() => setPageIndex(pageAt + 1)}>next</Button>
          </div>
        </div>}
      </FilesShell>
      {dragging && <div aria-hidden className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center border-2 border-dashed border-foreground bg-background/80 font-mono text-sm">
        drop files to upload{currentFolderId ? ` to ${folderById.get(currentFolderId)?.name ?? "folder"}` : ""}
      </div>}
      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        <DialogContent className="max-w-[min(56rem,calc(100%-2rem))] gap-3 p-3 sm:max-w-3xl">
          <DialogHeader className="pe-8">
            <DialogTitle className="truncate text-sm">{preview?.fileName ?? "File"}</DialogTitle>
            <DialogDescription>
              {preview ? <>{fileTypeLabel(preview.contentType)} / {preview.size < 1024 * 1024 ? `${Math.ceil(preview.size / 1024)} KB` : `${(preview.size / 1024 / 1024).toFixed(1)} MB`}
                {preview.publicUrl && <> / <a href={preview.publicUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">public link</a></>}</> : null}
            </DialogDescription>
          </DialogHeader>
          {preview && previewUrl && <div className="overflow-hidden rounded-lg border border-border bg-background">
            {preview.contentType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt={preview.fileName} className="max-h-[70vh] w-full object-contain" />
            ) : preview.contentType.startsWith("video/") ? (
              <video src={previewUrl} controls playsInline preload="metadata" aria-label={preview.fileName} className="max-h-[70vh] w-full" />
            ) : preview.contentType.startsWith("audio/") ? (
              <audio src={previewUrl} controls preload="metadata" aria-label={preview.fileName} className="w-full" />
            ) : preview.contentType === "application/pdf" ? (
              <iframe src={previewUrl} title={preview.fileName} className="h-[70vh] w-full" />
            ) : (
              <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="block p-4 underline">open file</a>
            )}
          </div>}
        </DialogContent>
      </Dialog>
      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => { if (!open && !busy) setPendingDelete(null); }}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader><AlertDialogTitle>delete {pendingDelete?.label}{pendingDelete?.forever ? " forever" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>{pendingDelete?.forever
              ? "This permanently removes it. This cannot be undone."
              : pendingDelete?.folders.length
                ? "Folders are removed now. The files inside go to trash for 30 days, and their links stop working until restored."
                : "It goes to trash for 30 days. Its links stop working until you restore it."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy}>cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => void run(async () => {
              const target = pendingDelete;
              if (!target) return;
              try {
                if (target.forever) {
                  await each(target.files, (id) => request(`/api/files/${encodeURIComponent(id)}?forever=1`, { method: "DELETE" }));
                  await loadTrash();
                } else {
                  await each(target.files, (id) => request(`/api/files/${encodeURIComponent(id)}`, { method: "DELETE" }));
                  // Folders go one at a time, deepest first, so a selected parent never races its child.
                  for (const folder of [...target.folders].sort((a, b) => b.path.length - a.path.length)) {
                    await request(`/api/files/${encodeURIComponent(folder.id)}`, jsonBody("DELETE", { type: "folder" }));
                  }
                }
                setSelected(new Set());
                setError(null);
                toast.success(target.forever ? "Deleted forever." : "Moved to trash.");
              } finally {
                setPendingDelete(null);
                await refresh();
              }
            })}>{busy ? "deleting…" : "delete"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-right" />
    </>
  );
}
