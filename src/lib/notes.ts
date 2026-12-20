import { isFiniteNumber, isRecord, parseJson } from "./json";
export interface Anchor {
  section: string;
  quote: string;
  sourceText?: string;
  offset: number;
  line: number;
}
export type Note = Anchor & { id: string; text: string; resolved: boolean };
export function parseNotes(raw: string): Note[] {
  const values = parseJson(raw);
  if (!Array.isArray(values)) throw new Error("Invalid review comments");
  return values.map((value: unknown) => {
    if (
      !isRecord(value) ||
      typeof value["id"] !== "string" ||
      typeof value["text"] !== "string" ||
      typeof value["resolved"] !== "boolean" ||
      typeof value["section"] !== "string" ||
      typeof value["quote"] !== "string" ||
      !isFiniteNumber(value["offset"]) ||
      !isFiniteNumber(value["line"]) ||
      !Number.isSafeInteger(value["offset"]) ||
      value["offset"] < 0 ||
      !Number.isSafeInteger(value["line"]) ||
      value["line"] < 1 ||
      (value["sourceText"] !== undefined &&
        typeof value["sourceText"] !== "string")
    ) {
      throw new Error(
        "Invalid review comment; existing comments were not modified",
      );
    }
    return {
      id: value["id"],
      text: value["text"],
      resolved: value["resolved"],
      section: value["section"],
      quote: value["quote"],
      offset: value["offset"],
      line: value["line"],
      ...(value["sourceText"] === undefined
        ? {}
        : { sourceText: value["sourceText"] }),
    };
  });
}
