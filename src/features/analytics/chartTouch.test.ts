import { type ReactElement, isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Charts keep their hovered item in useState(null) and measure their width in
// useState(0); stand in for both so the handlers run without a DOM.
const state = vi.hoisted(() => ({ nulls: [] as unknown[], ref: { current: null as unknown }, setActive: vi.fn() }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useRef: () => state.ref,
  useId: () => "test-id",
  useState: (initial: unknown) => {
    if (initial === 0) return [640, vi.fn()];
    if (initial === null) return [state.nulls.shift() ?? null, state.setActive];
    return [typeof initial === "function" ? (initial as () => unknown)() : initial, vi.fn()];
  },
  useEffect: () => {},
}));
import { HorizontalBarChart, StackedShareBar } from "./charts";
import { ColumnChart } from "./ColumnChart";
import { MultiSeriesChart } from "./MultiSeriesChart";
import { TimeSeriesChart } from "./TimeSeriesChart";
import { DonutChart } from "./DonutChart";
import { RadarChart, RadialBarChart, StackedColumnChart, TreemapChart, WaffleChart } from "./chartViews";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}

const data = [{ label: "Alpha", value: 3 }, { label: "Beta", value: 2 }, { label: "Gamma", value: 1 }];
const colorFor = () => "#123456";
const charts = [
  ["treemap", () => TreemapChart({ colorFor, data })],
  ["waffle", () => WaffleChart({ colorFor, data })],
  ["radial bars", () => RadialBarChart({ colorFor, data })],
  ["radar", () => RadarChart({ color: "#123456", data })],
  ["stacked columns", () => StackedColumnChart({
    formatLabel: (label: string) => label, labels: ["Mon", "Tue", "Wed"],
    series: [{ color: "#123456", id: "a", label: "A", values: [1, 2, 3] }],
  })],
  ["columns", () => ColumnChart({ colorFor, data })],
  ["donut", () => DonutChart({ colorFor, data, totalLabel: "applications" })],
  ["horizontal bars", () => HorizontalBarChart({ colorFor, data })],
  ["share strip", () => StackedShareBar({ colorFor, data })],
] as const;

beforeEach(() => state.setActive.mockClear());

describe.each(charts)("%s on touch screens", (_name, render) => {
  const leaveHandlers = () =>
    elements(render()).filter((element) => typeof element.props.onPointerLeave === "function");

  it("keeps a tapped item's details when a finger or pen lifts", () => {
    const handlers = leaveHandlers();
    expect(handlers.length).toBeGreaterThan(0);
    for (const element of handlers) {
      const currentTarget = {};
      const call = (name: string, event: object) => (element.props[name] as (event: object) => void)({ currentTarget, ...event });
      call("onPointerLeave", { pointerType: "touch", timeStamp: 10 });
      // A pen without hover lifts and leaves in one burst.
      call("onPointerUp", { pointerType: "pen", timeStamp: 1000 });
      call("onPointerLeave", { pointerType: "pen", timeStamp: 1003 });
    }
    expect(state.setActive).not.toHaveBeenCalled();
  });

  it("clears on mouse leave and when a scroll cancels the pointer", () => {
    const [element] = leaveHandlers();
    (element.props.onPointerLeave as (event: { pointerType: string }) => void)({ pointerType: "mouse" });
    (element.props.onPointerCancel as () => void)();
    expect(state.setActive.mock.calls).toEqual([[null], [null]]);
  });
});

describe("activity heatmap", () => {
  async function renderHeatmap(focusedDate: string | null = null) {
    const { AnalyticsPage } = await import("./AnalyticsPage");
    const { DEFAULT_ANALYTICS_SETTINGS, DEFAULT_USER_SETTINGS } = await import("../../lib/domain");
    const { application } = await import("../../test/assessmentFixtures");
    // Function components aren't rendered by this harness; call the ones on
    // the way down to the heatmap by name.
    const callNamed = (tree: unknown, name: string) => {
      const element = elements(tree).find((e) => typeof e.type === "function" && e.type.name === name)!;
      return (element.type as (props: unknown) => unknown)(element.props);
    };
    const page = AnalyticsPage({
      activities: [], analyticsSettings: { ...DEFAULT_ANALYTICS_SETTINGS, visibleCharts: ["activityCalendar"] },
      applications: [{ ...application, dateApplied: "2026-09-20" }], assessments: [], interviews: [],
      onUpdateAnalyticsSettings: vi.fn(), userSettings: DEFAULT_USER_SETTINGS,
    });
    const calendar = callNamed(page, "ActivityCalendar");
    // The heatmap's states: the day shown, then the day last focused.
    state.nulls = [null, focusedDate];
    return callNamed(calendar, "ActivityHeatmap");
  }

  it("keeps a tapped day's summary when the finger lifts and clears for a mouse", async () => {
    const heatmap = await renderHeatmap();
    const day = elements(heatmap).find((e) => e.type === "button" && typeof e.props.onPointerLeave === "function")!;

    (day.props.onPointerLeave as (event: { pointerType: string }) => void)({ pointerType: "touch" });
    expect(state.setActive).not.toHaveBeenCalled();
    (day.props.onPointerLeave as (event: { pointerType: string }) => void)({ pointerType: "mouse" });
    expect(state.setActive).toHaveBeenCalledWith(null);
  });

  it("clears a tapped day's summary when the heatmap scrolls", async () => {
    const heatmap = await renderHeatmap();
    const scroller = elements(heatmap).find((e) => typeof e.props.onScroll === "function")!;

    (scroller.props.onScroll as () => void)();
    expect(state.setActive).toHaveBeenCalledWith(null);
  });

  it("has one Tab stop, today, and moves between days with the arrow keys (#353)", async () => {
    vi.useFakeTimers({ now: new Date(2026, 8, 24, 12) });
    const heatmap = await renderHeatmap();
    vi.useRealTimers();
    const days = elements(heatmap).filter((e) => e.type === "button");
    const today = days.findIndex((day) => day.props.tabIndex === 0);
    expect(days.map((day) => day.props.tabIndex)).toEqual(days.map((_, index) => index === 23 ? 0 : -1));

    const buttons = days.map(() => ({ focus: vi.fn() }));
    const press = (key: string, from: number, modifiers = {}) => {
      const event = { currentTarget: { querySelectorAll: () => buttons }, key, preventDefault: vi.fn(), target: buttons[from], ...modifiers };
      const group = elements(heatmap).find((e) => e.props.role === "group")!;
      (group.props.onKeyDown as (event: unknown) => void)(event);
      const focused = buttons.findIndex((button) => button.focus.mock.calls.length > 0);
      buttons.forEach((button) => button.focus.mockClear());
      return { focused, handled: event.preventDefault.mock.calls.length > 0 };
    };

    expect(press("ArrowUp", today)).toEqual({ focused: today - 1, handled: true });
    expect(press("ArrowDown", today)).toEqual({ focused: today + 1, handled: true });
    expect(press("ArrowLeft", today)).toEqual({ focused: today - 7, handled: true });
    expect(press("ArrowRight", 0)).toEqual({ focused: 7, handled: true });
    // Past either end stays put; Tab and browser shortcuts are left alone.
    expect(press("ArrowLeft", 3)).toEqual({ focused: -1, handled: true });
    expect(press("ArrowDown", days.length - 1)).toEqual({ focused: -1, handled: true });
    expect(press("Tab", today)).toEqual({ focused: -1, handled: false });
    expect(press("ArrowLeft", today, { altKey: true })).toEqual({ focused: -1, handled: false });
  });

  it("returns to the last focused day and keeps its summary open while the keyboard scrolls (#353)", async () => {
    const heatmap = elements(await renderHeatmap("2026-09-10"));
    const group = heatmap.find((e) => e.props.role === "group")!;
    const days = heatmap.filter((e) => e.type === "button");
    const stops = days.filter((day) => day.props.tabIndex === 0);
    expect(stops.map((day) => day.key)).toEqual(["2026-09-10"]);
    // Firefox would otherwise add the scrolling area itself.
    expect(group.props.tabIndex).toBe(-1);

    (stops[0].props.onFocus as (event: unknown) => void)({ currentTarget: {} });
    expect(state.setActive).toHaveBeenCalledWith("2026-09-10");

    const box = (left: number, width: number) => () => ({ left, right: left + width, top: 0, width });
    const focused = { getBoundingClientRect: box(50, 20) };
    state.ref.current = {
      getBoundingClientRect: box(0, 300),
      querySelector: (selector: string) => selector === "button:focus-visible" ? focused : null,
    };
    (group.props.onScroll as () => void)();
    state.ref.current = null;
    expect(state.setActive).toHaveBeenLastCalledWith(expect.objectContaining({ day: expect.objectContaining({ date: "2026-09-10" }) }));
  });

  it("makes days 24px on touch screens (#353)", async () => {
    const heatmap = elements(await renderHeatmap());
    for (const day of heatmap.filter((e) => e.type === "button")) {
      expect(day.props.className).toContain("touch:h-6 touch:w-6");
    }
    // The rows must grow with the days, or they overlap.
    const columns = heatmap.filter((e) => /grid-rows-/.test(String(e.props.className)));
    expect(columns.length).toBeGreaterThan(1);
    for (const column of columns) {
      expect(column.props.className).toContain("touch:grid-rows-[14px_repeat(7,24px)]");
    }
  });

  it("keeps a day's summary inside the calendar and closes it when the day is out of view", async () => {
    const day = elements(await renderHeatmap()).find((e) => e.type === "button")!;
    const showAt = (left: number) => {
      state.ref.current = { getBoundingClientRect: () => ({ left: 100, right: 400, top: 0, width: 300 }) };
      (day.props.onPointerEnter as (event: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left, right: left + 20, top: 20, width: 20 }) } });
      state.ref.current = null;
      return state.setActive.mock.lastCall![0];
    };

    // Each half opens towards the middle, where there is room.
    expect(showAt(200).position).toEqual({ left: 100, top: 14 });
    expect(showAt(375).position).toEqual({ right: 5, top: 14 });
    // A day cut off by the edge.
    expect(showAt(95).position).toEqual({ left: 0, top: 14 });
    expect(showAt(385).position).toEqual({ right: 0, top: 14 });
    expect(showAt(20)).toBeNull();
    expect(showAt(500)).toBeNull();
  });
});

const periods = [
  { label: "2026-10-01", value: 1 }, { label: "2026-10-02", value: 4 }, { label: "2026-10-03", value: 2 },
];
describe.each([
  ["applications over time", () => TimeSeriesChart({ data: periods, grouping: "daily", seriesLabel: "Applications" })],
  ["activity comparison", () => MultiSeriesChart({
    grouping: "daily", series: [{ color: "#123456", data: periods, id: "applications", label: "Applications" }],
  })],
] as const)("%s on touch screens", (_name, render) => {
  const group = () => elements(render()).find((element) => element.props.role === "group")!;

  it("picks the tapped period on press and keeps it when the finger lifts", () => {
    const chart = group();
    const press = {
      clientX: 10_000,
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 200 }) },
    };

    (chart.props.onPointerDown as (event: unknown) => void)(press);
    // Far right of the plot is the last period.
    expect(state.setActive).toHaveBeenLastCalledWith(2);
    (chart.props.onPointerLeave as (event: { pointerType: string }) => void)({ pointerType: "touch" });
    expect(state.setActive).toHaveBeenCalledTimes(1);
  });

  it("still clears for a mouse and on pointer cancel", () => {
    const chart = group();
    (chart.props.onPointerLeave as (event: { pointerType: string }) => void)({ pointerType: "mouse" });
    (chart.props.onPointerCancel as () => void)();
    expect(state.setActive.mock.calls).toEqual([[null], [null]]);
  });
});
