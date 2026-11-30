import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { AppDialogs, askDate, askFollowUpDate, confirmAction, getOpenDialog } from "./AppDialogs";

function answer(value: boolean | string | null) {
  const request = getOpenDialog();
  if (!request) throw new Error("No dialog open");
  (request.resolve as (value: boolean | string | null) => void)(value);
}

afterEach(() => {
  const request = getOpenDialog();
  if (request?.kind === "confirm") request.resolve(false);
  else request?.resolve(null);
});

describe("confirmAction", () => {
  it("renders an in-app confirm that names the item and resolves with the answer", async () => {
    const result = confirmAction({ body: 'Delete "Data Intern" permanently?', confirmLabel: "Delete", title: "Delete job?" });
    const markup = renderToStaticMarkup(<AppDialogs />);

    expect(markup).toContain('role="alertdialog"');
    expect(markup).toContain("Delete job?");
    expect(markup).toContain("Delete &quot;Data Intern&quot; permanently?");
    expect(markup).toContain(">Cancel</button>");
    expect(markup).toContain("bg-red-600");
    answer(true);
    await expect(result).resolves.toBe(true);
  });

  it("cancels an open request when a new one opens", async () => {
    const first = confirmAction({ body: "a", confirmLabel: "OK", title: "First" });
    const second = askDate({ label: "Date", title: "Second", type: "date", validate: () => undefined, value: "" });

    await expect(first).resolves.toBe(false);
    expect(getOpenDialog()?.title).toBe("Second");
    answer(null);
    await expect(second).resolves.toBeNull();
  });
});

describe("askDate", () => {
  it("renders a native date-time picker prefilled with the current value", () => {
    void askDate({ label: "Date and time", title: "Set interview time", type: "datetime-local", validate: () => undefined, value: "2026-11-30T14:30" });
    const markup = renderToStaticMarkup(<AppDialogs />);

    expect(markup).toContain('type="datetime-local"');
    expect(markup).toContain('value="2026-11-30T14:30"');
    expect(markup).toContain("Set interview time");
  });
});

describe("askFollowUpDate", () => {
  it("returns null when cancelled, undefined for a cleared optional date, and the date otherwise", async () => {
    const cancelled = askFollowUpDate({ followUpNeeded: false });
    answer(null);
    await expect(cancelled).resolves.toBeNull();

    const cleared = askFollowUpDate({ followUpDate: "2026-12-01", followUpNeeded: false });
    answer("");
    await expect(cleared).resolves.toBeUndefined();

    const picked = askFollowUpDate({ followUpNeeded: true });
    answer("2026-12-05");
    await expect(picked).resolves.toBe("2026-12-05");
  });

  it("requires a date when follow-up is required", () => {
    void askFollowUpDate({ followUpNeeded: true });
    const request = getOpenDialog();

    expect(request?.kind === "date" && request.validate("")).toBeTruthy();
    expect(request?.kind === "date" && request.validate("2026-12-05")).toBeUndefined();
  });
});
