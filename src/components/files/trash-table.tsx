"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trashDaysLeft } from "@/lib/file-trash";

export type TrashedFile = { id: string; fileName: string; contentType: string; size: number; deletedAt: number };

export function TrashTable({ files, selected, busy, onToggle, onToggleAll, onRestore, onPurge }: {
  files: TrashedFile[]; selected: Set<string>; busy: boolean;
  onToggle: (id: string) => void; onToggleAll: (ids: string[]) => void;
  onRestore: (ids: string[]) => void; onPurge: (ids: string[]) => void;
}) {
  const head = "text-xs font-normal text-muted-foreground";
  return (
    <Table aria-label="Trash" aria-busy={busy} className="min-w-[640px] table-fixed border-b border-border">
      <TableHeader><TableRow>
        <TableHead className="w-12 pl-4 md:pl-6"><Checkbox aria-label="Select all on this page" checked={files.length > 0 && files.every((file) => selected.has(file.id))} onCheckedChange={() => onToggleAll(files.map((file) => file.id))} /></TableHead>
        <TableHead className={`w-[45%] ${head}`}>name</TableHead>
        <TableHead className={head}>deleted</TableHead>
        <TableHead className={head}>removed in</TableHead>
        <TableHead className={`w-[24%] ${head}`}>actions</TableHead>
      </TableRow></TableHeader>
      <TableBody>
        {files.map((file) => <TableRow key={file.id} data-state={selected.has(file.id) ? "selected" : undefined}>
          <TableCell className="pl-4 md:pl-6"><Checkbox aria-label={`Select ${file.fileName}`} checked={selected.has(file.id)} onCheckedChange={() => onToggle(file.id)} /></TableCell>
          <TableCell className="max-w-0 truncate" title={file.fileName}>{file.fileName}</TableCell>
          <TableCell className="text-xs text-muted-foreground">{new Date(file.deletedAt).toLocaleDateString()}</TableCell>
          <TableCell className="text-xs text-muted-foreground">{trashDaysLeft(file.deletedAt, Date.now())} days</TableCell>
          <TableCell><div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Restore ${file.fileName}`} onClick={() => onRestore([file.id])}>restore</Button>
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Delete ${file.fileName} forever`} onClick={() => onPurge([file.id])}>delete forever</Button>
          </div></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>
  );
}
