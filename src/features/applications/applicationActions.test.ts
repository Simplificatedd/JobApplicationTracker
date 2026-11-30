import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canDeleteApplication,
  confirmApplicationDelete,
} from "./applicationActions";
import { getOpenDialog } from "../../components/AppDialogs";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("canDeleteApplication", () => {
  it("always allows deleting archived applications", () => {
    expect(canDeleteApplication({ archivedAt: "2026-10-01" }, false)).toBe(true);
  });

  it("allows deleting active applications only when enabled", () => {
    expect(canDeleteApplication({}, false)).toBe(false);
    expect(canDeleteApplication({}, true)).toBe(true);
  });
});

describe("confirmApplicationDelete", () => {
  it("asks before permanently deleting and returns the answer", async () => {
    const answer = confirmApplicationDelete({ jobTitle: "Data Intern" });
    const request = getOpenDialog();

    expect(request).toMatchObject({
      body: 'Delete "Data Intern" permanently? This also removes linked contacts, interviews, and activity.',
      confirmLabel: "Delete",
      kind: "confirm",
    });
    if (request?.kind === "confirm") request.resolve(false);
    await expect(answer).resolves.toBe(false);
  });
});
