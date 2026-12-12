import type { ParsedArgs } from "../core/types.js";
import { runTodosCommand } from "./todos.js";

// `ibx add "title"` is shorthand for `ibx todos add "title"`.
export async function runAddCommand(parsed: ParsedArgs) {
  await runTodosCommand({
    ...parsed,
    positionals: ["todos", "add", ...parsed.positionals.slice(1)],
  });
}
