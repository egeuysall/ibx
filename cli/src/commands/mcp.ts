import { execFileSync } from "node:child_process";
import { requireConfig } from "../core/config.js";
import { EXIT_CODE } from "../core/constants.js";
import { CliError } from "../core/errors.js";
import { print } from "../core/output.js";
import type { ParsedArgs } from "../core/types.js";

/** `ibx mcp add` connects Claude Code to the hosted MCP server with the key you are logged in with. */
export async function runMcpCommand(parsed: ParsedArgs) {
  const action = parsed.positionals[1] ?? "add";
  if (action !== "add") throw new CliError(`Unknown subcommand: ${action}. Try ibx mcp add.`, { exitCode: EXIT_CODE.VALIDATION, code: "SUBCOMMAND_INVALID" });
  const config = await requireConfig();
  const url = `${config.baseUrl}/api/mcp`;
  const claude = (...args: string[]) => execFileSync("claude", ["mcp", ...args], { stdio: "ignore" });
  const elsewhere = `Any other agent: add ${url} with the header "Authorization: Bearer <your API key>".`;

  // Replaces an earlier entry, so running this again picks up a new key.
  try { claude("remove", "--scope", "user", "ibx"); } catch { /* Nothing to replace. */ }
  try {
    claude("add", "--scope", "user", "--transport", "http", "ibx", url, "--header", `Authorization: Bearer ${config.apiKey}`);
  } catch (error) {
    // The thrown message repeats the whole command, key included, so it is never shown.
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw new CliError(`${missing ? "Claude Code is not installed." : "Claude Code could not add the server."} ${elsewhere}`, { exitCode: EXIT_CODE.UNKNOWN, code: "MCP_ADD_FAILED" });
  }
  print(`Added ibx to Claude Code. Restart it, then ask about your calendar.\n${elsewhere}`);
}
