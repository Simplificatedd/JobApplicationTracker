import { afterEach, describe, expect, it, vi } from "vitest";

// Hook-host as in TableCells.test.tsx: call the component as a function with a
// tiny useState, no DOM needed.
const host = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[] }));
vi.mock("react", () => ({
  useState(initial: unknown) {
    const i = host.cursor++;
    if (!(i in host.slots)) host.slots[i] = typeof initial === "function" ? initial() : initial;
    return [host.slots[i], (value: unknown) => { host.slots[i] = typeof value === "function" ? value(host.slots[i]) : value; }];
  },
}));
import { DateTimeInput } from "./DateTimeInput";

type Element = { type: unknown; props: Record<string, unknown> };
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const e = node as Element; return [e, ...elements(e.props.children)];
}
function render(value: string, onChange = vi.fn()) {
  host.cursor = 0;
  const tree = DateTimeInput({ onChange, value });
  const input = elements(tree).find((e) => e.type === "input")!;
  return { input, onChange };
}

afterEach(() => { host.slots = []; vi.unstubAllEnvs(); });

describe("DateTimeInput (#401)", () => {
  it("types in another zone, and shows times from Now or a deadline button in that zone", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    render("");
    host.slots[0] = "Europe/London"; // picked London under Change
    // "Now" wrote Singapore's 12:00 without an offset: London's clock says 04:00.
    const { input, onChange } = render("2026-12-10T12:00");
    expect(input.props.value).toBe("2026-12-10T04:00");
    (input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "2026-12-10T04:05" } });
    expect(onChange).toHaveBeenCalledWith("2026-12-10T04:05+00:00");
  });

  it("passes a plain wall time through in the display zone", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    const { input, onChange } = render("");
    (input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "2026-12-10T14:00" } });
    expect(onChange).toHaveBeenCalledWith("2026-12-10T14:00");
  });
});
