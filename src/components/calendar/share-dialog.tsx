"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type Share = { title: string; url: string; note: string; stop: () => void };

/** The link is shown, and copying is its own click because Safari only allows the clipboard from one. */
export function ShareDialog({ share, onClose }: { share: Share; onClose: () => void }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>{share.title}</DialogTitle></DialogHeader>
      <Input readOnly aria-label="Public link" value={share.url} onFocus={(event) => event.target.select()} className="h-8 border border-border bg-background px-2 text-xs normal-case!" />
      <p className="text-xs text-muted-foreground">{share.note}</p>
      <div className="flex justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={share.stop}>stop sharing</Button>
        <Button type="button" size="sm" onClick={() => void navigator.clipboard.writeText(share.url).then(() => toast.success("Link copied."), () => toast.error("Could not copy."))}>copy link</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
