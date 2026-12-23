import { runMcpCommand } from "./commands/mcp.js";
import { runAddCommand } from "./commands/add.js";
import { runAttachCommand } from "./commands/attach.js";
import { runAuthCommand } from "./commands/auth.js";
import { runCalendarCommand } from "./commands/calendar.js";
import { runFilesCommand } from "./commands/files.js";
import { runOperationCommand, runSearchCommand } from "./commands/agenda.js";
import { runPageCommand } from "./commands/page.js";
import { runPublishCommand } from "./commands/publish.js";
import { runSelfUpdateCommand } from "./commands/self-update.js";
import { runSyncCommand } from "./commands/sync.js";
import { runTodosCommand } from "./commands/todos.js";
import type { ParsedArgs } from "./core/types.js";

export const CLI_COMMANDS = {
  auth: {
    description: "Sign in, inspect the current account, or sign out.",
    examples: [
      "ibx login",
      "ibx login --api-key iak_...",
      "ibx auth status",
      "ibx whoami",
      "ibx auth logout",
    ],
    run: runAuthCommand,
  },
  add: {
    description: "Add a todo.",
    examples: [
      'ibx add "plan the launch"',
      'ibx n --input "follow up"',
      "ibx",
    ],
    run: runAddCommand,
  },
  todos: {
    description: "List and manage tasks.",
    examples: [
      "ibx list",
      "ibx todos list --view today",
      "ibx todos today-done",
      'ibx todos add "email pat"',
      "ibx todos done --id <id>",
      "ibx todos open --id <id>",
      "ibx todos delete --id <id>",
      "ibx todos set --id <id> --start 14:00",
    ],
    run: runTodosCommand,
  },
  calendar: {
    description: "Manage calendars, their public links and the private feed.",
    examples: ["ibx calendar list", "ibx calendar add school", "ibx calendar share <id>", "ibx calendar status", "ibx calendar rotate"],
    run: runCalendarCommand,
  },
  events: {
    description: "List, add, change and share calendar events.",
    examples: ["ibx events list", 'ibx events add "study" --start 2026-12-23T16:00 --minutes 45', "ibx events update <id> --start 2026-12-24T16:00", "ibx events share <id>"],
    run: (parsed: ParsedArgs) => runOperationCommand("event", parsed),
  },
  meet: {
    description: "Start, schedule and end video meetings; read their summaries.",
    examples: ["ibx meet start", 'ibx meet schedule "sync" --start 2026-12-23T16:00', "ibx meet summary <code>", "ibx meet todo <code>", "ibx meet booking on"],
    run: (parsed: ParsedArgs) => runOperationCommand("meet", parsed),
  },
  search: {
    description: "Search todos, events, summaries and files.",
    examples: ['ibx search launch plan'],
    run: runSearchCommand,
  },
  mcp: {
    description: "Connect your agents to ibx over MCP.",
    examples: ["ibx mcp add"],
    run: (parsed: ParsedArgs) => runMcpCommand(parsed),
  },
  sync: {
    description: "Pull the latest account changes.",
    examples: ["ibx sync --json"],
    run: runSyncCommand,
  },
  page: {
    description: "Create a rich task page.",
    examples: ['ibx page create "launch notes"'],
    run: runPageCommand,
  },
  publish: {
    description: "Publish or unpublish a task page to bri.",
    examples: ["ibx publish <todo-id>", "ibx publish unpublish <todo-id>"],
    run: runPublishCommand,
  },
  attach: {
    description: "Add and manage file attachments.",
    examples: [
      "ibx attach <todo-id> <file>",
      "ibx attach <file> --directory /projects",
      "ibx attach list <todo-id>",
      "ibx attach list --all",
    ],
    run: runAttachCommand,
  },
  files: {
    description: "Browse and organize the files library.",
    examples: [
      "ibx files tree",
      "ibx files list --directory /projects",
      "ibx files upload <file>",
      "ibx files mkdir /projects",
      'ibx files rename <id> "new name"',
      "ibx files move <file-id> <folder-id>",
      "ibx files public <file-id>",
      "ibx files delete <file-id>",
    ],
    run: runFilesCommand,
  },
  "self-update": {
    description: "Update the installed cli.",
    examples: ["ibx self-update"],
    run: async () => runSelfUpdateCommand(),
  },
} satisfies Record<
  string,
  {
    description: string;
    examples: string[];
    run: (args: ParsedArgs) => Promise<void>;
  }
>;

export type CliCommandName = keyof typeof CLI_COMMANDS;
