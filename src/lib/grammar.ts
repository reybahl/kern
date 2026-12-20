import type { LanguageRegistration } from "@shikijs/core";
import { EmulatedRegExp } from "oniguruma-to-es";
import { isRecord } from "./json";

/** Preserve RegExp emulation options across the inline worker boundary. */
export function packGrammars(grammar: unknown): string {
  return JSON.stringify(grammar, (_: string, value: unknown): unknown =>
    value instanceof RegExp
      ? {
          $regex: value.source,
          flags: value.flags,
          options: "rawOptions" in value ? value.rawOptions : undefined,
        }
      : value,
  );
}

export function unpackGrammars(data: string): LanguageRegistration[] {
  const parsed: unknown = JSON.parse(
    data,
    (_: string, value: unknown): unknown => {
      if (!isRecord(value) || typeof value["$regex"] !== "string") return value;
      if (typeof value["flags"] !== "string")
        throw new Error("Invalid grammar flags");
      const options = value["options"];
      if (isRecord(options))
        return new EmulatedRegExp(value["$regex"], value["flags"], options);
      return new RegExp(value["$regex"], value["flags"]);
    },
  );
  const grammars: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  // Shiki bundles may include additional embedded grammars. All come from the
  // pinned build dependency, never from user documents or network messages.
  if (
    !grammars.length ||
    !grammars.every(
      (grammar) =>
        isRecord(grammar) &&
        typeof grammar["name"] === "string" &&
        typeof grammar["scopeName"] === "string" &&
        Array.isArray(grammar["patterns"]),
    )
  ) {
    throw new Error("Invalid bundled grammars");
  }
  return grammars as LanguageRegistration[];
}
