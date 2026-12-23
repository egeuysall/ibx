"use client";

import { useEffect, useRef, useState } from "react";
import { request } from "@/components/calendar/request";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import type { SearchResult } from "@/lib/search";

/** One box over todos, events, meeting summaries and files, on a button or cmd+k. */
export function SearchEverything() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: SearchResult[] }>({ query: "", results: [] });
  const [active, setActive] = useState(0);
  const [reading, setReading] = useState(0);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const wanted = query.trim();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The editor uses cmd+k for links, and cmd+shift+k jumps to "add a todo".
      if (event.defaultPrevented || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // New files are read the first time the box is opened after they arrive.
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    void (async () => {
      for (let round = 0; round < 50 && !stopped; round += 1) {
        const { indexed, remaining } = await request<{ indexed: number; remaining: number }>("/api/search", "POST");
        if (stopped) return;
        setReading(indexed ? remaining : 0);
        if (!indexed || !remaining) return;
      }
    })().catch(() => setReading(0));
    return () => { stopped = true; };
  }, [open]);

  useEffect(() => {
    if (wanted.length < 2) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      request<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(wanted)}`)
        .then(({ results }) => { if (!stale) { setFound({ query: wanted, results }); setActive(0); setError(""); } })
        .catch((reason: Error) => { if (!stale) setError(reason.message); });
    }, 200);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [wanted]);

  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }); }, [active]);

  const results = wanted.length < 2 ? [] : found.results;
  const status = error || (wanted.length < 2 ? "type at least 2 letters." : found.query !== wanted ? "searching..." : results.length ? "" : "nothing found.");

  return <>
    <Button type="button" variant="outline" size="sm" aria-label="Search everything" onClick={() => setOpen(true)}
      className="w-full justify-between pr-1 group-data-[collapsible=icon]:justify-center">
      <span className="group-data-[collapsible=icon]:hidden">search</span>
      <KbdGroup className="group-data-[collapsible=icon]:hidden">
        <Kbd className="bg-foreground/10">&#8984;</Kbd><Kbd className="bg-foreground/10">K</Kbd>
      </KbdGroup>
      <span aria-hidden className="hidden group-data-[collapsible=icon]:inline">?</span>
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="top-[10dvh] translate-y-0 sm:max-w-lg">
        <DialogHeader><DialogTitle>search everything</DialogTitle></DialogHeader>
        <Input autoFocus aria-label="Search" placeholder="todos, files, events, summaries" value={query} maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.min(Math.max(index + (event.key === "ArrowDown" ? 1 : -1), 0), Math.max(results.length - 1, 0)));
            } else if (event.key === "Enter" && results[active]) {
              event.preventDefault();
              list.current?.querySelector<HTMLAnchorElement>('[data-active="true"]')?.click();
            }
          }}
          className="h-9 border border-border bg-background px-2" />
        {reading > 0 && <p role="status" className="text-xs text-muted-foreground">still reading {reading} files...</p>}
        {status && <p role="status" className="text-xs text-muted-foreground">{status}</p>}
        <div ref={list} className="flex max-h-[55dvh] min-w-0 flex-col overflow-y-auto">
          {results.map((result, index) => <a key={`${result.kind}:${result.id}`} href={result.href} data-active={index === active}
            {...(result.kind === "file" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            onMouseMove={() => setActive(index)} onClick={() => setOpen(false)}
            className="flex min-w-0 shrink-0 flex-col gap-0.5 rounded-md px-2 py-1.5 no-underline data-[active=true]:bg-muted">
            <span className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="truncate text-sm">{result.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{result.kind === "meeting" ? "summary" : result.kind}</span>
            </span>
            {result.snippet && <span className="truncate text-xs text-muted-foreground">{result.snippet}</span>}
          </a>)}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
