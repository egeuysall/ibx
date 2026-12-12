import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { api, convex } from "@/lib/convex-server";
import { formatBytes } from "@/lib/public-file-lookup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "shared folder · ibx", robots: { index: false, follow: false } };

export default async function SharedFolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const folder = /^[a-z0-9]{20,64}$/.test(id) ? await convex.query(api.files.getSharedFolder, { folderId: id }) : null;
  if (!folder) notFound();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-4 px-4 py-10">
      <h1 className="text-sm text-muted-foreground">{`> ${folder.name}`}</h1>
      {folder.files.length === 0 ? <p className="text-sm text-muted-foreground">no public files in this folder.</p>
        : <ul className="divide-y divide-border border-y border-border">
          {folder.files.map((file) => <li key={file.id}>
            <a href={`/f/${file.id}`} className="flex min-h-11 items-center justify-between gap-4 py-2 text-sm no-underline hover:underline">
              <span className="min-w-0 truncate">{file.fileName}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(file.size)}</span>
            </a>
          </li>)}
        </ul>}
    </main>
  );
}
