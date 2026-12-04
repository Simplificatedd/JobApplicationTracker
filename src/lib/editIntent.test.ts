import { describe, expect, it } from "vitest";
import { getInlineEditorState, trimOptional } from "./editIntent";

describe("getInlineEditorState (#306)", () => {
  const initial = { name: undefined as string | undefined, type: "unknown" };

  it("reports a closed, untouched, changed or saving editor", () => {
    expect(getInlineEditorState(null, null, false)).toBe("closed");
    expect(getInlineEditorState({ ...initial }, initial, false)).toBe("clean");
    expect(getInlineEditorState({ ...initial, name: "OA" }, initial, false)).toBe("dirty");
    expect(getInlineEditorState({ ...initial, name: "OA" }, initial, true)).toBe("saving");
  });

  it("treats a field typed into and cleared again as unchanged", () => {
    expect(getInlineEditorState({ ...initial, name: "" }, initial, false)).toBe("clean");
    expect(getInlineEditorState("", "", false)).toBe("clean");
  });
});

describe("trimOptional (#383)", () => {
  it("trims text and turns blank or missing text into undefined", () => {
    expect(trimOptional("  Acme  ")).toBe("Acme");
    expect(trimOptional("   ")).toBeUndefined();
    expect(trimOptional("")).toBeUndefined();
    expect(trimOptional(undefined)).toBeUndefined();
  });
});
