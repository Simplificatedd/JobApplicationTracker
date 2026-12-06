import { type ReactElement, isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The table measures its scroll area into useState(0) and keeps dragged widths
// in useState(null). Stand in for the measurement and run effects at once, so
// any effect that writes widths back would show up as an onColumnWidthsChange
// call.
const host = vi.hoisted(() => ({
  viewportWidth: 0,
  setDraft: vi.fn(),
  setScrollEdges: vi.fn(),
}));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useRef: () => ({ current: null }),
  useState: (initial: unknown) => {
    if (initial === 0) return [host.viewportWidth, vi.fn()];
    if (initial === null) return [null, host.setDraft];
    if (typeof initial === "object" && initial && "hasMoreBefore" in initial) {
      return [initial, host.setScrollEdges];
    }
    return [initial, vi.fn()];
  },
  useEffect: (effect: () => void) => { effect(); },
}));
import { application } from "../../test/assessmentFixtures";
import { DEFAULT_VISIBLE_APPLICATION_COLUMNS } from "../../lib/domain";
import { DEFAULT_SORT_STATE } from "./applicationFilters";
import { formatDate, formatUpdatedAt } from "../../lib/format";
import {
  APPLICATION_TABLE_COLUMNS,
  ApplicationsTable,
  DEFAULT_COLUMN_WIDTHS,
  getBaseWidthForDisplayedWidth,
  getPinnedScrollPadding,
  shrinkColumnWidthsToViewport,
  stretchColumnWidthsToViewport,
} from "./ApplicationsTable";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}

const visibleColumns = APPLICATION_TABLE_COLUMNS.filter(
  (column) => !column.canHide || DEFAULT_VISIBLE_APPLICATION_COLUMNS.includes(column.id),
);
const total = (widths: Record<string, number>) =>
  visibleColumns.reduce((sum, column) => sum + widths[column.id], 0);

function renderTable(viewportWidth: number, columnWidths = DEFAULT_COLUMN_WIDTHS, enableDraggableColumnWidths = true) {
  host.viewportWidth = viewportWidth;
  const onColumnWidthsChange = vi.fn();
  const tree = ApplicationsTable({
    applications: [application],
    columnWidths,
    coverLetters: [],
    enableDeleteActiveApplications: false,
    enableDraggableColumnWidths,
    onArchiveApplication: vi.fn(),
    onColumnWidthsChange,
    onDeleteApplication: vi.fn(),
    onOpenApplication: vi.fn(),
    onOpenContacts: vi.fn(),
    onPreviewResume: vi.fn(),
    onRestoreApplication: vi.fn(),
    onSortChange: vi.fn(),
    onUpdateApplication: vi.fn(),
    resumes: [],
    sort: DEFAULT_SORT_STATE,
    visibleApplicationColumns: DEFAULT_VISIBLE_APPLICATION_COLUMNS,
    workingResumeId: null,
  });
  const all = elements(tree);
  const colWidths = all.filter((e) => e.type === "col").map((e) => parseInt((e.props.style as { width: string }).width, 10));
  const separator = (label: string) => all.find((e) => e.props["aria-label"] === `Resize ${label} column`)!;
  return { all, colWidths, onColumnWidthsChange, separator };
}

beforeEach(() => host.setDraft.mockClear());
afterEach(() => vi.unstubAllGlobals());

describe("stretchColumnWidthsToViewport", () => {
  it("fills a wider viewport without changing the base widths", () => {
    const stretched = stretchColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 1566);

    expect(total(stretched)).toBe(1566);
    expect(total(DEFAULT_COLUMN_WIDTHS)).toBe(1487);
  });

  it("leaves widths alone when the viewport is narrower than the table", () => {
    expect(stretchColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 926)).toEqual(DEFAULT_COLUMN_WIDTHS);
  });
});

describe("shrinkColumnWidthsToViewport (#316)", () => {
  it("shrinks the default columns to fit a wide-enough screen without cutting below a minimum", () => {
    const shrunk = shrinkColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 1300);

    expect(total(shrunk)).toBeLessThanOrEqual(1300);
    expect(total(shrunk)).toBeGreaterThan(1290);
    for (const column of visibleColumns) expect(shrunk[column.id]).toBeGreaterThanOrEqual(column.minWidth);
  });

  it("keeps widths that already fit, and stops at the minimums so a narrow screen scrolls", () => {
    expect(shrinkColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 1600)).toEqual(DEFAULT_COLUMN_WIDTHS);
    expect(shrinkColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 0)).toEqual(DEFAULT_COLUMN_WIDTHS);
    const squeezed = shrinkColumnWidthsToViewport(visibleColumns, DEFAULT_COLUMN_WIDTHS, 911);
    for (const column of visibleColumns) expect(squeezed[column.id]).toBe(column.minWidth);
  });

  it("raises a width saved below today's minimum, with or without dragging, so a saved Scheduled width doesn't cut the time", () => {
    const saved = { ...DEFAULT_COLUMN_WIDTHS, interviewDateTime: 190 };
    expect(renderTable(0, saved).colWidths.reduce((a, b) => a + b)).toBe(total(DEFAULT_COLUMN_WIDTHS));
    expect(renderTable(0, saved, false).colWidths.reduce((a, b) => a + b)).toBe(total(DEFAULT_COLUMN_WIDTHS));
  });

  it("shrinks the table to the screen only when columns can't be dragged", () => {
    expect(renderTable(1300, DEFAULT_COLUMN_WIDTHS, false).colWidths.reduce((a, b) => a + b)).toBe(1300);
    expect(renderTable(1300).colWidths.reduce((a, b) => a + b)).toBe(total(DEFAULT_COLUMN_WIDTHS));
  });
});

describe("Updated column (#316)", () => {
  it("shows the Updated date alone, with the time in its tooltip", () => {
    const row = renderTable(1600).all.find((e) => e.props.application === application && "visibleColumnIds" in e.props)!;
    const rowTree = elements((row.type as (props: unknown) => unknown)(row.props));
    const cell = rowTree.find((e) => e.props.columnId === "updatedAt")!;
    const text = (cell.type as (props: unknown) => Element)(cell.props);
    expect(text.props).toMatchObject({ title: formatUpdatedAt(application.updatedAt), value: formatDate(application.updatedAt) });
  });
});

describe("Actions column header (#308)", () => {
  const header = (all: Element[], label: string) => all.find((e) => e.type === "th" && e.props.title === label)!;
  const sortButton = (th: Element) => elements(th.props.children).find((e) => e.type === "button" && !("aria-label" in e.props));

  it("has no sort button while other columns keep theirs", () => {
    const { all } = renderTable(926);
    expect(sortButton(header(all, "Actions"))).toBeUndefined();
    expect(header(all, "Actions").props["aria-sort"]).toBeUndefined();
    expect(sortButton(header(all, "Job title"))).toBeDefined();
  });

  it("has no resize handle and ignores a saved width, while other columns still resize", () => {
    const { all, colWidths, separator } = renderTable(926, { ...DEFAULT_COLUMN_WIDTHS, actions: 300 });
    expect(separator("Actions")).toBeUndefined();
    expect(separator("Job title")).toBeDefined();
    expect(colWidths.at(-1)).toBe(DEFAULT_COLUMN_WIDTHS.actions);
    expect(all.some((e) => e.type === "th" && e.props.title === "Actions")).toBe(true);
  });

  it("resizes other columns as if Actions had its default width", () => {
    const resize = (columnWidths: typeof DEFAULT_COLUMN_WIDTHS) => {
      const { onColumnWidthsChange, separator } = renderTable(1566, columnWidths);
      (separator("Job title").props.onKeyDown as (event: { key: string }) => void)({ key: "ArrowRight" });
      return onColumnWidthsChange.mock.calls[0][0] as typeof DEFAULT_COLUMN_WIDTHS;
    };
    const fromOldWidth = resize({ ...DEFAULT_COLUMN_WIDTHS, actions: 300 });
    expect(fromOldWidth).toEqual(resize(DEFAULT_COLUMN_WIDTHS));
    expect(fromOldWidth.actions).toBe(DEFAULT_COLUMN_WIDTHS.actions);
  });
});

describe("keyboard focus beside pinned columns", () => {
  it("pads the scroll area by the pinned Job Title and Actions widths plus ring room", () => {
    expect(getPinnedScrollPadding(["jobTitle", "status", "actions"], DEFAULT_COLUMN_WIDTHS)).toBe(
      `${DEFAULT_COLUMN_WIDTHS.jobTitle + 8}px ${DEFAULT_COLUMN_WIDTHS.actions + 8}px`,
    );
  });

  it("leaves only ring room for a hidden pinned column", () => {
    expect(getPinnedScrollPadding(["status", "actions"], DEFAULT_COLUMN_WIDTHS)).toBe(
      `8px ${DEFAULT_COLUMN_WIDTHS.actions + 8}px`,
    );
    expect(getPinnedScrollPadding(["jobTitle", "status"], DEFAULT_COLUMN_WIDTHS)).toBe(
      `${DEFAULT_COLUMN_WIDTHS.jobTitle + 8}px 8px`,
    );
  });

  it("scrolls a keyboard-focused control fully into view, but not a clicked one", () => {
    const { all } = renderTable(926);
    const viewport = all.find((e) => "data-pinned-edge-start" in e.props)!;
    const focus = (focusVisible: boolean) => {
      const target = { matches: () => focusVisible, scrollIntoView: vi.fn() };
      (viewport.props.onFocus as (event: { target: typeof target }) => void)({ target });
      return target.scrollIntoView;
    };

    expect(focus(true)).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(focus(false)).not.toHaveBeenCalled();
  });

  it("is applied to the table's scroll area", () => {
    const { all } = renderTable(926);
    const viewport = all.find((e) => "data-pinned-edge-start" in e.props)!;

    expect((viewport.props.style as { scrollPaddingInline: string }).scrollPaddingInline).toBe(
      getPinnedScrollPadding(["jobTitle", "actions"], DEFAULT_COLUMN_WIDTHS),
    );
  });
});

describe("getBaseWidthForDisplayedWidth", () => {
  it("returns the displayed width when nothing is stretched", () => {
    expect(getBaseWidthForDisplayedWidth(visibleColumns, DEFAULT_COLUMN_WIDTHS, "status", 240, 926)).toBe(240);
  });

  it("finds the base width that stretches back to the displayed width", () => {
    const base = getBaseWidthForDisplayedWidth(visibleColumns, DEFAULT_COLUMN_WIDTHS, "status", 240, 1566);
    const stretched = stretchColumnWidthsToViewport(
      visibleColumns,
      { ...DEFAULT_COLUMN_WIDTHS, status: Math.round(base) },
      1566,
    );

    // Rounding and the last column's remainder allow a pixel either way.
    expect(Math.abs(stretched.status - 240)).toBeLessThanOrEqual(1);
  });
});

describe("applications table column widths", () => {
  it("stretches for display on a wide screen but never saves the stretched widths", () => {
    const { colWidths, onColumnWidthsChange } = renderTable(1566);

    expect(colWidths.reduce((sum, width) => sum + width, 0)).toBe(1566);
    expect(onColumnWidthsChange).not.toHaveBeenCalled();
  });

  it("shrinks back to the saved widths on a narrower screen", () => {
    const { colWidths } = renderTable(926);

    expect(colWidths).toEqual(visibleColumns.map((column) => DEFAULT_COLUMN_WIDTHS[column.id]));
  });

  it("saves a keyboard resize as the base width that shows the requested width", () => {
    const { colWidths, onColumnWidthsChange, separator } = renderTable(1566);
    const statusIndex = visibleColumns.findIndex((column) => column.id === "status");
    (separator("Status").props.onKeyDown as (event: { key: string }) => void)({ key: "ArrowRight" });

    const saved = onColumnWidthsChange.mock.calls[0][0] as Record<string, number>;
    const shown = stretchColumnWidthsToViewport(visibleColumns, saved, 1566);
    expect(Math.abs(shown.status - (colWidths[statusIndex] + 16))).toBeLessThanOrEqual(1);
    // Other columns keep their saved (unstretched) widths.
    expect(saved.company).toBe(DEFAULT_COLUMN_WIDTHS.company);
  });

  it("saves a dragged width once, on release, without stretching the other columns", () => {
    const listeners = new Map<string, (event: { clientX: number }) => void>();
    vi.stubGlobal("document", {
      addEventListener: (type: string, fn: (event: { clientX: number }) => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
      body: { style: {} },
    });
    const { onColumnWidthsChange, separator } = renderTable(926);
    (separator("Company").props.onPointerDown as (event: object) => void)({
      clientX: 500, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    });
    listeners.get("pointermove")!({ clientX: 540 });
    expect(onColumnWidthsChange).not.toHaveBeenCalled();
    listeners.get("pointerup")!({ clientX: 540 });

    expect(onColumnWidthsChange).toHaveBeenCalledTimes(1);
    expect(onColumnWidthsChange.mock.calls[0][0]).toEqual({ ...DEFAULT_COLUMN_WIDTHS, company: DEFAULT_COLUMN_WIDTHS.company + 40 });
  });

  it("resets a column to its unstretched default without a separate reset strip", () => {
    const wide = { ...DEFAULT_COLUMN_WIDTHS, status: 400 };
    const { all, onColumnWidthsChange, separator } = renderTable(1566, wide);
    (separator("Status").props.onDoubleClick as () => void)();
    expect(onColumnWidthsChange).toHaveBeenLastCalledWith({ ...wide, status: DEFAULT_COLUMN_WIDTHS.status });

    expect(all.find((e) => e.type === "button" && [e.props.children].flat().includes("Reset column sizes"))).toBeUndefined();
  });
});

describe("pinned column edges", () => {
  it("fits the desktop viewport into its flex parent instead of guessing its height", () => {
    const { all } = renderTable(926);
    const viewport = all.find((e) => "data-pinned-edge-start" in e.props)!;
    expect(viewport.props.className).toContain("min-h-0");
    expect(viewport.props.className).toContain("xl:flex-1");
    expect(viewport.props.className).not.toContain("max-h-");
  });

  it("keeps a usable table height on short desktop windows so the page scrolls instead", () => {
    const { all } = renderTable(926);
    const panel = all.find((e) => e.type === "section")!;
    expect(panel.props.className).toContain("xl:min-h-64");
    expect(panel.props.className).not.toContain("xl:min-h-0");
  });

  it("sizes the panel to its rows instead of stretching short lists to the window", () => {
    const { all } = renderTable(926);
    const panel = all.find((e) => e.type === "section")!;
    expect(panel.props.className).not.toContain("flex-1");
  });

  it("starts with no edge and gives the pinned headers an edge for scrolled content", () => {
    const { all } = renderTable(926);
    const viewport = all.find((e) => "data-pinned-edge-start" in e.props)!;
    const header = (label: string) => all.find((e) => e.type === "th" && e.props.title === label)!;

    expect(viewport.props["data-pinned-edge-start"]).toBe(false);
    expect(viewport.props["data-pinned-edge-end"]).toBe(false);
    expect(header("Job title").props.className).toContain("sticky left-0 [[data-pinned-edge-start=true]_&]:shadow-");
    expect(header("Actions").props.className).toContain("sticky right-0 [[data-pinned-edge-end=true]_&]:shadow-");
    expect(header("Company").props.className).not.toContain("data-pinned-edge");
  });

  it("shows an edge on whichever side has content scrolled under it", () => {
    const { all } = renderTable(926);
    const viewport = all.find((e) => "data-pinned-edge-start" in e.props)!;
    const ref = (viewport as unknown as { ref: { current: unknown } }).ref;
    const update = (scrollLeft: number) => {
      host.setScrollEdges.mockClear();
      ref.current = { clientWidth: 926, scrollLeft, scrollWidth: 1455 };
      (viewport.props.onScroll as () => void)();
      const updater = host.setScrollEdges.mock.calls[0][0] as (current: object) => object;
      return updater({ hasMoreAfter: false, hasMoreBefore: false });
    };

    expect(update(0)).toEqual({ hasMoreAfter: true, hasMoreBefore: false });
    expect(update(200)).toEqual({ hasMoreAfter: true, hasMoreBefore: true });
    expect(update(1455 - 926)).toEqual({ hasMoreAfter: false, hasMoreBefore: true });
  });
});
