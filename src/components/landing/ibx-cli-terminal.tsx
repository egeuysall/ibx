"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockLine } from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { CliAnsiOutput } from "@/components/landing/cli-ansi-output";

type Entry = { command: string; output: string };
type ShellBuiltin = "clear" | "history" | "help" | "exit";
const installCommand = "curl -fsSL https://ibx.egeuysal.com/install.sh | bash";
const mcpCommand = "ibx login && ibx mcp add";
const terminalStorageKey = "ibx:landing-cli:v1";
const terminalOpenKey = "ibx:landing-cli-open:v1";
const terminalWidthKey = "ibx:landing-cli-width:v1";
const minPanelWidth = 320;

function clampPanelWidth(width: number) {
  const viewportWidth = window.innerWidth;
  const minWidth = Math.min(minPanelWidth, Math.max(280, viewportWidth - 280));
  const maxWidth = Math.max(minWidth, Math.min(viewportWidth * 0.8, viewportWidth - 320));
  return Math.round(Math.min(maxWidth, Math.max(minWidth, width)));
}

function CopyCommand({ command }: { command: string }) {
  const lines = useHighlightedCode(command, "bash");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  return (
    <CodeBlock className="mt-3 rounded-sm border border-border text-xs" size="sm" style={{ background: "var(--code-highlight-bg)" }}>
      <CodeBlockActions>
        <button type="button" className="rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground" onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true))}>
          {copied ? "copied" : "copy"}
        </button>
      </CodeBlockActions>
      <CodeBlockContent wrap>
        {lines.map((line, index) => <CodeBlockLine key={index}>{line}</CodeBlockLine>)}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function CliOutput({ output }: { output: string }) {
  return (
    <CodeBlock className="mt-1 rounded-none border-0 !bg-transparent text-xs" style={{ background: "transparent" }}>
      <CodeBlockContent wrap className="!bg-transparent px-0 py-0" style={{ background: "transparent" }}>
        <CliAnsiOutput output={output} />
      </CodeBlockContent>
    </CodeBlock>
  );
}

function tokenizeCommandLine(value: string): string[] | null {
  const input = value.trim();
  if (!input) return null;
  const tokens: string[] = [];
  let token = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let active = false;

  for (const character of input) {
    if (escaped) {
      token += character;
      escaped = false;
      active = true;
    } else if (character === "\\" && quote !== "'") {
      escaped = true;
      active = true;
    } else if (quote) {
      if (character === quote) quote = null;
      else token += character;
      active = true;
    } else if (character === "'" || character === '"') {
      quote = character;
      active = true;
    } else if (/\s/.test(character)) {
      if (active) tokens.push(token);
      token = "";
      active = false;
    } else {
      token += character;
      active = true;
    }
  }

  if (quote || escaped) return null;
  if (active) tokens.push(token);
  return tokens;
}

function getShellBuiltin(value: string): ShellBuiltin | null {
  const normalized = value.trim().toLowerCase();
  if (/^(?:ibx\s+)?(?:clear|cls)$/.test(normalized)) return "clear";
  if (/^(?:ibx\s+)?history$/.test(normalized)) return "history";
  if (normalized === "help") return "help";
  if (/^(?:ibx\s+)?(?:exit|quit)$/.test(normalized)) return "exit";
  return null;
}

export function IbxCliTerminal() {
  const [command, setCommand] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const workspaceInputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const historyRef = useRef<string[]>([]);
  const sessionIdRef = useRef<string | null>(null);
  const historyCursorRef = useRef(-1);
  const historyDraftRef = useRef("");
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState(0);
  const panelWidthRef = useRef(0);
  const hasSavedWidthRef = useRef(false);
  const [restored, setRestored] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [transitionsReady, setTransitionsReady] = useState(false);

  useEffect(() => {
    try {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (navigation?.type === "reload") sessionStorage.removeItem(terminalStorageKey);
      const savedOpen = sessionStorage.getItem(terminalOpenKey);
      if (savedOpen === "true" || savedOpen === "false") setOpen(savedOpen === "true");
      const saved = navigation?.type === "reload" ? null : sessionStorage.getItem(terminalStorageKey);
      if (saved) {
        const state = JSON.parse(saved) as { sessionId?: string; command?: string; entries?: Entry[]; history?: string[]; open?: boolean };
        if (state.sessionId && /^[A-Za-z0-9_-]{32}$/.test(state.sessionId)) sessionIdRef.current = state.sessionId;
        if (typeof state.command === "string") setCommand(state.command);
        if (Array.isArray(state.entries)) setEntries(state.entries.slice(-10));
        if (Array.isArray(state.history)) setHistory(state.history.slice(-100));
        if (typeof state.open === "boolean") setOpen(state.open);
      }
      sessionIdRef.current ??= crypto.randomUUID().replaceAll("-", "");
      const width = Number(localStorage.getItem(terminalWidthKey));
      hasSavedWidthRef.current = Number.isFinite(width) && width > 0;
      const initialWidth = clampPanelWidth(hasSavedWidthRef.current ? width : window.innerWidth / 2);
      panelWidthRef.current = initialWidth;
      setPanelWidth(initialWidth);
    } catch {
      const initialWidth = clampPanelWidth(window.innerWidth / 2);
      panelWidthRef.current = initialWidth;
      setPanelWidth(initialWidth);
    }
    setRestored(true);
    setMounted(true);
    const timeout = window.setTimeout(() => setTransitionsReady(true), 50);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(terminalStorageKey, JSON.stringify({ sessionId: sessionIdRef.current, command, entries, history, open }));
      sessionStorage.setItem(terminalOpenKey, String(open));
    } catch { /* terminal continues without browser storage */ }
  }, [command, entries, history, open, restored]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    document.body.classList.toggle("ibx-cli-workspace-open", open);
    document.body.style.transition = transitionsReady ? "margin-right 360ms cubic-bezier(.2, .75, .25, 1)" : "none";
    const syncPageWidth = () => {
      document.body.style.marginRight = open && window.innerWidth > 640 ? `${panelWidth}px` : "0px";
    };
    syncPageWidth();
    window.addEventListener("resize", syncPageWidth);
    if (panelWidth > 0) document.documentElement.style.setProperty("--cli-workspace-width", `${panelWidth}px`);
    return () => {
      window.removeEventListener("resize", syncPageWidth);
      document.body.classList.remove("ibx-cli-workspace-open");
      document.body.style.marginRight = "";
      document.body.style.transition = "";
    };
  }, [open, panelWidth, transitionsReady]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 640) return;
      const nextWidth = hasSavedWidthRef.current ? clampPanelWidth(panelWidthRef.current) : Math.round(window.innerWidth / 2);
      panelWidthRef.current = nextWidth;
      setPanelWidth(nextWidth);
      if (hasSavedWidthRef.current) {
        try { localStorage.setItem(terminalWidthKey, String(nextWidth)); } catch { /* keep the current width */ }
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (transcriptRef.current) transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
  }, [entries, busy]);

  function resizeTo(width: number) {
    const next = clampPanelWidth(width);
    panelWidthRef.current = next;
    setPanelWidth(next);
    hasSavedWidthRef.current = true;
    return next;
  }

  function finishResize() {
    document.body.classList.remove("ibx-cli-workspace-resizing");
    try { localStorage.setItem(terminalWidthKey, String(panelWidthRef.current)); } catch { /* keep the current width */ }
  }

  function closeWorkspace() {
    restoreFocusRef.current = true;
    setOpen(false);
  }

  useEffect(() => {
    if (open) {
      workspaceInputRef.current?.focus({ preventScroll: true });
    } else if (restoreFocusRef.current) {
      inputRef.current?.focus({ preventScroll: true });
      restoreFocusRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeWorkspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  async function run(value = command) {
    const normalized = value.trim();
    if (!normalized || busy) return;
    const builtin = getShellBuiltin(normalized);
    if (builtin) {
      const nextHistory = [...historyRef.current, normalized].slice(-100);
      historyRef.current = nextHistory;
      historyCursorRef.current = -1;
      setHistory(nextHistory);
      setCommand("");
      if (builtin === "clear") {
        setEntries([]);
      } else if (builtin === "exit") {
        setOpen(false);
      } else {
        const output = builtin === "history"
          ? nextHistory.slice(0, -1).map((item, index) => `${String(index + 1).padStart(3, " ")}  ${item}`).join("\n") || "no commands yet."
          : "shell: clear, history, help, exit, pwd, ls, cat, touch, mkdir, rm, echo, printf, date, whoami, curl\nredirect echo/printf output with > or >>; cli: ibx --help";
        setEntries((current) => [...current.slice(-5), { command: normalized, output }]);
      }
      return;
    }
    const args = tokenizeCommandLine(normalized);
    const nextHistory = [...historyRef.current, normalized].slice(-100);
    historyRef.current = nextHistory;
    historyCursorRef.current = -1;
    setHistory(nextHistory);
    if (!args) {
      setEntries((current) => [...current.slice(-5), {
        command: normalized,
        output: "enter a complete command. quotes group text; commands run in the demo environment.",
      }]);
      return;
    }
    setBusy(true);
    setCommand("");
    const sessionId = sessionIdRef.current ?? (sessionIdRef.current = crypto.randomUUID().replaceAll("-", ""));
    try {
      const response = await fetch("/api/landing-cli", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ibx-demo-session": sessionId },
        body: JSON.stringify({ args }),
      });
      const result = await response.json();
      setEntries((current) => [...current.slice(-9), { command: normalized, output: result.output ?? result.error ?? "no output." }]);
      if (args[0]?.toLowerCase() === "ibx") {
        window.dispatchEvent(new CustomEvent("ibx:landing-workspace-updated", { detail: { sessionId } }));
      }
    } catch {
      setEntries((current) => [...current.slice(-5), { command: normalized, output: "could not reach the cli runner." }]);
    } finally {
      setBusy(false);
      workspaceInputRef.current?.focus({ preventScroll: true });
    }
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
      event.preventDefault();
      setOpen(true);
      void run("clear");
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const commands = historyRef.current;
      if (!commands.length) return;
      event.preventDefault();
      if (event.key === "ArrowUp") {
        if (historyCursorRef.current === -1) historyDraftRef.current = event.currentTarget.value;
        historyCursorRef.current = Math.min(commands.length - 1, historyCursorRef.current + 1);
      } else if (historyCursorRef.current >= 0) {
        historyCursorRef.current -= 1;
      } else {
        return;
      }
      const cursor = historyCursorRef.current;
      setCommand(cursor < 0 ? historyDraftRef.current : commands[commands.length - 1 - cursor]);
    }
  }

  return (
    <section className="mt-10" aria-labelledby="ibx-terminal-title">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h2 id="ibx-terminal-title" className="text-sm font-semibold leading-5 text-foreground">try the cli</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">try ibx --help or ibx files list. commands run in an isolated demo account, not your own.</p>
        </div>
      </div>
      <CopyCommand command={installCommand} />
      <p className="mt-3 text-xs leading-5 text-muted-foreground">then connect claude code to your tasks, calendar and meetings over mcp.</p>
      <CopyCommand command={mcpCommand} />

      <form
        className="mt-3 flex items-baseline gap-2 font-mono text-[13px]"
        onSubmit={(event) => { event.preventDefault(); if (!command.trim()) return; setOpen(true); void run(); }}
      >
        <span className="text-xs text-muted-foreground">$</span>
        <input
          ref={inputRef}
          aria-label="try an ibx cli command"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-none placeholder:text-muted-foreground/70"
          placeholder="ibx --help"
          value={command}
          onChange={(event) => { historyCursorRef.current = -1; setCommand(event.target.value); }}
          onKeyDown={handleInputKeyDown}
        />
      </form>

      {mounted && createPortal((
        <aside
          aria-label="ibx cli workspace"
          aria-hidden={!open}
          inert={!open}
          data-open={open}
          data-ready={transitionsReady}
          className="cli-workspace-panel fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-background text-foreground md:w-[var(--cli-workspace-width,50vw)]"
          style={{ width: "var(--cli-workspace-width, 50vw)" }}
        >
          <div className="cli-workspace-resizer" role="separator" aria-label="resize terminal" aria-orientation="vertical" aria-valuemin={minPanelWidth} aria-valuenow={panelWidth} tabIndex={0}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const direction = event.key === "ArrowLeft" ? 1 : -1;
              const next = resizeTo(panelWidth + direction * 24);
              hasSavedWidthRef.current = true;
              try { localStorage.setItem(terminalWidthKey, String(next)); } catch { /* keep the current width */ }
            }}
            onPointerDown={(event) => {
              if (window.innerWidth <= 640) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              document.body.classList.add("ibx-cli-workspace-resizing");
            }}
            onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resizeTo(window.innerWidth - event.clientX); }}
            onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); finishResize(); }}
            onPointerCancel={finishResize}
            onLostPointerCapture={finishResize}
          />
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4 font-mono text-xs">
            <div className="flex h-full items-stretch gap-5">
              <span className="flex items-center border-b border-foreground px-1 text-foreground">terminal</span>
              <a className="flex items-center text-muted-foreground hover:text-foreground" href="https://ibx.egeuysal.com/docs/guides/cli" target="_blank" rel="noreferrer">command reference</a>
            </div>
            <button className="text-muted-foreground hover:text-foreground" type="button" onClick={closeWorkspace} aria-label="close cli workspace">close</button>
          </header>

          <div ref={transcriptRef} className="flex-1 overflow-y-auto px-5 py-5 font-mono text-xs leading-5 sm:px-7" aria-live="polite">
            <p className="mb-5 text-muted-foreground">ibx · isolated demo account</p>
            {entries.length === 0 && <p className="text-muted-foreground">run any command from the current cli, starting with `ibx`.</p>}
            <div className="space-y-4">
              {entries.map((entry, index) => (
                <div key={`${entry.command}-${index}`}>
                  <p className="text-foreground">$ {entry.command}</p>
                  <CliOutput output={entry.output} />
                </div>
              ))}
              {busy && <p className="text-muted-foreground">running…</p>}
            </div>
          </div>
          <form className="flex shrink-0 items-center gap-3 border-t border-border px-5 py-4 font-mono text-[13px] sm:px-7" onSubmit={(event) => { event.preventDefault(); void run(); }}>
            <span className="text-xs text-muted-foreground">$</span>
            <input ref={workspaceInputRef} aria-label="cli command" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-none placeholder:text-muted-foreground/70" placeholder="ibx --help" value={command} onChange={(event) => { historyCursorRef.current = -1; setCommand(event.target.value); }} onKeyDown={handleInputKeyDown} />
            <button className="text-xs hover:text-muted-foreground disabled:opacity-50" disabled={busy || !command.trim()} type="submit">run</button>
          </form>
        </aside>
      ), document.body)}
    </section>
  );
}
