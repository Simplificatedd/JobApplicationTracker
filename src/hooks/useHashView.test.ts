import { describe, expect, it } from "vitest";
import { viewFromHash } from "./useHashView";

describe("viewFromHash", () => {
  it("reads every page from its hash", () => {
    for (const view of ["applications", "archive", "analytics", "resumes", "coverLetters", "settings"]) {
      expect(viewFromHash(`#/${view}`)).toBe(view);
    }
  });

  it("falls back to Applications for a missing or unknown hash", () => {
    expect(viewFromHash("")).toBe("applications");
    expect(viewFromHash("#/")).toBe("applications");
    expect(viewFromHash("#/nope")).toBe("applications");
    expect(viewFromHash("#/toString")).toBe("applications");
  });

  it("accepts a hash without the leading slash", () => {
    expect(viewFromHash("#settings")).toBe("settings");
  });
});
