import { isFiniteNumber, isRecord } from "../lib/json";

export interface ViewportPoint {
  key: string;
  x: number;
  y: number;
}

export type FrameMessage =
  | { type: "navigation"; code: string; shift: boolean; alt: boolean }
  | { type: "restored"; positions: ViewportPoint[]; version: number }
  | ({ type: "position" } & ViewportPoint);

function isPoint(value: unknown): value is ViewportPoint {
  return (
    isRecord(value) &&
    typeof value["key"] === "string" &&
    isFiniteNumber(value["x"]) &&
    isFiniteNumber(value["y"])
  );
}

export function frameMessage(value: unknown): FrameMessage | undefined {
  if (!isRecord(value)) return;
  if (value["type"] === "position" && isPoint(value))
    return { type: "position", ...value };
  if (
    value["type"] === "navigation" &&
    typeof value["code"] === "string" &&
    typeof value["shift"] === "boolean" &&
    typeof value["alt"] === "boolean"
  ) {
    return {
      type: "navigation",
      code: value["code"],
      shift: value["shift"],
      alt: value["alt"],
    };
  }
  if (
    value["type"] === "restored" &&
    isFiniteNumber(value["version"]) &&
    Array.isArray(value["positions"]) &&
    value["positions"].every(isPoint)
  ) {
    return {
      type: "restored",
      version: value["version"],
      positions: value["positions"],
    };
  }
  return undefined;
}
