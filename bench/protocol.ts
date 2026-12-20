import { isFiniteNumber, isRecord, parseJson } from "../src/lib/json";

export interface Report {
  stage: string;
  error?: string;
  name?: string;
  content?: string;
  path?: string;
  kind?: string;
  short?: boolean;
  pass?: boolean;
  focus?: boolean;
  highlighted?: boolean;
  reloaded?: boolean;
  stable?: boolean;
  conflict?: boolean;
  cards?: number;
  mean?: number;
  appMs?: number;
  pageMs?: number;
  keys?: number[];
  restore?: number[];
  frameTimes?: number[];
  scroll?: number[];
  resize?: number[];
}

/** Decode native stdout without letting JSON's `any` escape the boundary. */
export function parseReport(text: string): Report {
  const value = parseJson(text);
  if (!isRecord(value)) throw new Error("Invalid benchmark report");
  if (typeof value["stage"] !== "string" && typeof value["error"] !== "string")
    throw new Error("Benchmark report has no stage");
  for (const key of ["stage", "error", "name", "content", "path", "kind"]) {
    if (value[key] !== undefined && typeof value[key] !== "string")
      throw new Error(`Invalid report field: ${key}`);
  }
  for (const key of [
    "short",
    "pass",
    "focus",
    "highlighted",
    "reloaded",
    "stable",
    "conflict",
  ]) {
    if (value[key] !== undefined && typeof value[key] !== "boolean")
      throw new Error(`Invalid report field: ${key}`);
  }
  for (const key of ["cards", "mean", "appMs", "pageMs"]) {
    if (value[key] !== undefined && !isFiniteNumber(value[key]))
      throw new Error(`Invalid report field: ${key}`);
  }
  for (const key of ["keys", "restore", "frameTimes", "scroll", "resize"]) {
    const items: unknown = value[key];
    if (
      items !== undefined &&
      (!Array.isArray(items) || !items.every(isFiniteNumber))
    )
      throw new Error(`Invalid report field: ${key}`);
  }
  // All declared fields were validated; retain extra fields in the raw report.
  return {
    ...value,
    stage: typeof value["stage"] === "string" ? value["stage"] : "error",
  };
}
