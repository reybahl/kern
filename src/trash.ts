import { required } from "./lib/assert";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { isFiniteNumber, isRecord, parseJson } from "./lib/json";
export interface Deleted {
  root?: string;
  id: string;
  name: string;
  time: number;
}
type Stored = Deleted & { text: string; comments: string | null };
const prefix = "trash:";
function parseStored(raw: string): Stored {
  const value = parseJson(raw);
  if (
    !isRecord(value) ||
    typeof value["id"] !== "string" ||
    typeof value["name"] !== "string" ||
    !isFiniteNumber(value["time"]) ||
    typeof value["text"] !== "string" ||
    (value["comments"] !== null && typeof value["comments"] !== "string")
  ) {
    throw new Error("Invalid Trash recovery data; no files were changed.");
  }
  return {
    id: value["id"],
    name: value["name"],
    time: value["time"],
    text: value["text"],
    comments: value["comments"],
  };
}
export async function archive(
  root: string,
  name: string,
  expected: string,
  actual?: string,
): Promise<Deleted> {
  if (isTauri()) return invoke("trash_file", { root, name, expected });
  if (actual !== expected) throw new Error("conflict");
  const item: Stored = {
    id: crypto.randomUUID(),
    name,
    time: Date.now(),
    text: expected,
    comments: localStorage.getItem("review:" + name),
  };
  // Reserve the recovery copy before removing anything from browser storage.
  localStorage.setItem(prefix + item.id, JSON.stringify(item));
  localStorage.setItem("hidden:" + name, "1");
  localStorage.removeItem("md:" + name);
  localStorage.removeItem("review:" + name);
  return item;
}
export async function deleted(root: string): Promise<Deleted[]> {
  if (isTauri()) return invoke("trash_entries", { root });
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) =>
      parseStored(required(localStorage.getItem(key), "Trash entry")),
    )
    .sort((a, b) => b.time - a.time);
}
export async function restore(root: string, id: string): Promise<string> {
  if (isTauri()) return invoke("restore_file", { root, id });
  const raw = localStorage.getItem(prefix + id);
  if (!raw) throw Error("This file is no longer in Trash.");
  const { name, text, comments } = parseStored(raw);
  if (
    localStorage.getItem("md:" + name) !== null ||
    localStorage.getItem("review:" + name) !== null
  )
    throw Error("The original name is in use. Rename that file first.");
  localStorage.setItem("md:" + name, text);
  if (comments !== null) localStorage.setItem("review:" + name, comments);
  localStorage.removeItem("hidden:" + name);
  localStorage.removeItem(prefix + id);
  return name;
}
