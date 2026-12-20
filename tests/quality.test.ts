import { describe, expect, test } from "bun:test";
import { required } from "../src/lib/assert";
import { parseNotes } from "../src/lib/notes";
import { frameMessage } from "../src/viewers/messages";
import { parseReport } from "../bench/protocol";
import { errorMessage } from "../src/lib/errors";

describe("typed boundaries", () => {
  test("invariants accept falsy values and reject missing values", () => {
    expect(required(0, "count")).toBe(0);
    expect(required(false, "flag")).toBe(false);
    expect(required("", "text")).toBe("");
    expect(() => required(null, "document")).toThrow("Missing document");
    expect(() => {
      required(undefined, "document");
    }).toThrow("Missing document");
    expect(errorMessage(new Error("conflict"))).toBe("conflict");
    expect(errorMessage("conflict")).toBe("conflict");
  });
  test("review sidecars validate every entry before returning data", () => {
    const note = {
      id: "note",
      text: "Review this",
      resolved: false,
      section: "Plan",
      quote: "Retry",
      offset: 3,
      line: 1,
    };
    expect(parseNotes(JSON.stringify([note]))).toEqual([note]);
    expect(
      parseNotes(JSON.stringify([{ ...note, sourceText: "**Retry**" }]))[0]
        ?.sourceText,
    ).toBe("**Retry**");
    for (const value of [
      null,
      {},
      [null],
      [{ ...note, offset: "3" }],
      [{ ...note, resolved: "false" }],
      [note, {}],
    ]) {
      expect(() => parseNotes(JSON.stringify(value))).toThrow();
    }
  });
  test("opaque-frame messages reject malformed coordinates and commands", () => {
    const point = { type: "position", key: "page", x: 0, y: 24 } as const;
    expect(frameMessage(point)).toEqual(point);
    expect(
      frameMessage({
        type: "navigation",
        code: "KeyK",
        shift: false,
        alt: false,
      })?.type,
    ).toBe("navigation");
    expect(
      frameMessage({ type: "restored", positions: [point], version: 2 })?.type,
    ).toBe("restored");
    for (const value of [
      null,
      {},
      { ...point, y: Infinity },
      { ...point, x: "0" },
      { type: "restored", positions: [{}], version: 1 },
      { type: "navigation", code: 1, shift: false, alt: false },
    ]) {
      expect(frameMessage(value)).toBeUndefined();
    }
  });
  test("native reports reject invalid metric types and nonfinite samples", () => {
    expect(parseReport('{"stage":"keys","keys":[1,2]}').keys).toEqual([1, 2]);
    expect(parseReport('{"error":"failed"}').stage).toBe("error");
    for (const value of [
      "null",
      "{}",
      '{"stage":1}',
      '{"stage":"keys","keys":["1"]}',
      '{"stage":"ready","focus":"true"}',
      '{"stage":"one","cards":1e999}',
    ]) {
      expect(() => parseReport(value)).toThrow();
    }
  });
});
