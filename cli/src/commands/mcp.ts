import { execFileSync } from "node:child_process";
import { loadConfig, requireConfig } from "../core/config.js";
import { DEFAULT_BASE_URL, EXIT_CODE } from "../core/constants.js";
import { CliError } from "../core/errors.js";
import { print } from "../core/output.js";
import type { ParsedArgs } from "../core/types.js";
import { runAuthCommand } from "./auth.js";

/** `ibx mcp add` signs you in the same way `ibx login` does, then connects Claude Code to the hosted MCP server. */
export async function runMcpCommand(parsed: ParsedArgs) {
  const action = parsed.positionals[1] ?? "add";
  if (action !== "add") throw new CliError(`Unknown subcommand: ${action}. Try ibx mcp add.`, { exitCode: EXIT_CODE.VALIDATION, code: "SUBCOMMAND_INVALID" });
  const claude = (...args: string[]) => execFileSync("claude", args, { stdio: "ignore" });
  const elsewhere = (url: string) => `Any other agent: add ${url} with the header "Authorization: Bearer <your API key>".`;
  const current = await loadConfig();
  const baseUrl = typeof parsed.options.url === "string" ? parsed.options.url : current?.baseUrl;

  // Checked first, so nobody signs in only to find there is nothing to connect.
  try { claude("--version"); } catch {
    throw new CliError(`Claude Code is not installed. ${elsewhere(`${baseUrl ?? DEFAULT_BASE_URL}/api/mcp`)}`, { exitCode: EXIT_CODE.UNKNOWN, code: "MCP_ADD_FAILED" });
  }
  // A key supplied by the environment has no one to sign in.
  if (current?.createdAt !== "environment") {
    await runAuthCommand({ ...parsed, positionals: ["auth", "login"], options: { ...parsed.options, ...(baseUrl ? { url: baseUrl } : {}) } });
  }
  const config = await requireConfig();
  const url = `${config.baseUrl}/api/mcp`;

  // Replaces an earlier entry, so running this again picks up a new key.
  try { claude("mcp", "remove", "--scope", "user", "ibx"); } catch { /* Nothing to replace. */ }
  try {
    claude("mcp", "add", "--scope", "user", "--transport", "http", "ibx", url, "--header", `Authorization: Bearer ${config.apiKey}`);
  } catch {
    // The thrown message repeats the whole command, key included, so it is never shown.
    throw new CliError(`Claude Code could not add the server. ${elsewhere(url)}`, { exitCode: EXIT_CODE.UNKNOWN, code: "MCP_ADD_FAILED" });
  }
  print("Added ibx to Claude Code. Restart it, then ask about your calendar.");
}
