import { requireConfig } from "../core/config.js";
import { EXIT_CODE } from "../core/constants.js";
import { CliError } from "../core/errors.js";
import { requestJson } from "../core/http.js";
import { InputError, OPERATIONS, runOperation } from "../core/operations.js";
import { print, printJson } from "../core/output.js";
import type { ParsedArgs } from "../core/types.js";

/** `ibx events add --title x --start y` runs the event_add operation; results are printed as JSON. */
export async function runOperationCommand(group: "calendar" | "event" | "meet" | "search", parsed: ParsedArgs) {
  const action = parsed.positionals[1] ?? "list";
  const name = group === "search" ? "search" : `${group}_${action === "rm" ? "delete" : action}`;
  const operation = OPERATIONS.find((item) => item.name === name);
  if (!operation) {
    const choices = OPERATIONS.filter((item) => item.name.startsWith(`${group}_`)).map((item) => item.name.slice(group.length + 1));
    throw new CliError(`Unknown subcommand: ${action}. Try ${choices.join(", ")}.`, { exitCode: EXIT_CODE.VALIDATION, code: "SUBCOMMAND_INVALID" });
  }
  const input: Record<string, unknown> = { ...parsed.options };
  delete input.json;
  // Required values can also be given without their flags: ibx meet summary <code>.
  const first = Object.keys(operation.fields)[0];
  if (first && input[first] === undefined && parsed.positionals[2] !== undefined) input[first] = parsed.positionals[2];
  for (const [key, field] of Object.entries(operation.fields)) {
    if (field.type === "number" && input[key] !== undefined) input[key] = Number(input[key]);
  }
  const config = await requireConfig();
  const client = {
    baseUrl: config.baseUrl,
    call: <T>(url: string, method = "GET", body?: unknown) =>
      requestJson<T>(config, url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { action: `${method} ${url}` }),
  };
  const result = await Promise.resolve().then(() => runOperation(client, name, input)).catch((error: unknown) => {
    throw error instanceof InputError ? new CliError(error.message, { exitCode: EXIT_CODE.VALIDATION, code: "INPUT_INVALID" }) : error;
  });
  if (parsed.options.json === true) return printJson(result);
  print(JSON.stringify(result, null, 2));
}

/** `ibx search launch plan`: every word after the command is part of the query. */
export async function runSearchCommand(parsed: ParsedArgs) {
  const query = String(parsed.options.query ?? parsed.positionals.slice(1).join(" "));
  return runOperationCommand("search", { ...parsed, positionals: ["search"], options: { ...parsed.options, query } });
}
