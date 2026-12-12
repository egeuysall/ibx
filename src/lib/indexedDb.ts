import {
  clearOfflineCachedTodos,
  clearOfflineThoughtsAndPrompts,
  getOfflineCachedTodos,
  listOfflineThoughts,
  setOfflineCachedTodos,
  upsertManyOfflineThoughts,
  upsertOfflineThought,
} from "@/lib/offline/db";
import type { LocalThought, TodoItem } from "@/lib/types";


export async function listLocalThoughts() {
  return await listOfflineThoughts();
}

export async function upsertLocalThought(thought: LocalThought) {
  await upsertOfflineThought(thought);
}

export async function upsertManyLocalThoughts(thoughts: LocalThought[]) {
  await upsertManyOfflineThoughts(thoughts);
}

export async function clearLocalThoughts() {
  await clearOfflineThoughtsAndPrompts();
}

export async function getCachedTodos() {
  return await getOfflineCachedTodos();
}

export async function setCachedTodos(todos: TodoItem[]) {
  await setOfflineCachedTodos(todos);
}

export async function clearCachedTodos() {
  await clearOfflineCachedTodos();
}
