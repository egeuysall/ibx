export type FileRecord = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  visibility: "public" | "private";
  createdAt: number;
  updatedAt: number;
  parentKind: "todo" | "thought" | "file";
  parentId: string;
  folderId?: string | null;
  url: string;
  publicUrl: string | null;
  storageProvider: "convex" | "r2";
  expiresAt?: number;
  views?: number;
};

export type FolderRecord = {
  id: string;
  name: string;
  slug: string;
  parentFolderId: string | null;
  path: string[];
  shared?: boolean;
};

export type FilesPage = {
  files: FileRecord[];
  folders: FolderRecord[];
  cursor: string | null;
  isDone: boolean;
  username: string | null;
};
