import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

// The small hook host used by dialogUsability.test.tsx: run real handlers
// without a DOM dependency.
const host = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], cleanups: [] as (() => void)[] }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState(initial: unknown) {
    const i = host.cursor++;
    if (!(i in host.slots)) host.slots[i] = typeof initial === "function" ? initial() : initial;
    return [host.slots[i], (value: unknown) => { host.slots[i] = typeof value === "function" ? value(host.slots[i]) : value; }];
  },
  useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
    const i = host.cursor++; const previous = host.slots[i] as unknown[] | undefined;
    if (previous && deps.every((d, n) => Object.is(d, previous[n]))) return;
    host.slots[i] = deps;
    host.effects.push(() => { host.cleanups[i]?.(); host.cleanups[i] = effect() ?? (() => {}); });
  },
  useRef(initial: unknown) {
    const i = host.cursor++;
    if (!(i in host.slots)) host.slots[i] = { current: initial };
    return host.slots[i];
  },
  useCallback: (fn: unknown) => fn,
}));
vi.mock("react-dom", () => ({ createPortal: (node: unknown) => node }));
import { AppShell, SIDEBAR_STATE_STORAGE_KEY } from "./AppShell";

type Element = { type: unknown; props: Record<string, unknown> };
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node) || !("type" in node)) return [];
  const e = node as Element; return [e, ...elements(e.props.children)];
}
function render<T>(component: () => T): T { host.cursor = 0; const tree = component(); host.effects.splice(0).forEach(effect => effect()); return tree; }
const call = (fn: unknown, ...args: unknown[]) => (fn as (...args: unknown[]) => unknown)(...args);
const byLabel = (tree: unknown, label: string) => elements(tree).find(e => e.props["aria-label"] === label);
const named = (tree: unknown, name: string) => elements(tree).find(e => typeof e.type === "function" && e.type.name === name);

const storage = new Map<string, string>();
const listeners = new Map<string, (event: unknown) => void>();
let desktop = true;
let onMediaChange = () => {};
beforeEach(() => {
  host.cursor = 0; host.slots = []; host.effects = []; host.cleanups = [];
  storage.clear(); listeners.clear(); desktop = true;
  vi.stubGlobal("window", {
    scrollTo: vi.fn(),
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    // Only the 1280px query follows `desktop`, so other breakpoint hooks see a non-phone layout.
    matchMedia: (query: string) => ({ get matches() { return query === "(min-width: 1280px)" && desktop; }, addEventListener: (_: string, fn: () => void) => { if (query === "(min-width: 1280px)") onMediaChange = fn; }, removeEventListener() {} }),
  });
  vi.stubGlobal("document", { addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn), removeEventListener: (type: string) => listeners.delete(type) });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

function props(overrides: Partial<ComponentProps<typeof AppShell>> = {}): ComponentProps<typeof AppShell> {
  return {
    children: null, currentView: "applications", enableBetaAnalytics: false, enableNotificationBell: false, groupedNotifications: false,
    navigationDisplayMode: "side", notifications: [], onDismissNotification: vi.fn(), onMarkNotificationsOpened: vi.fn(),
    onOpenApplicationFromNotification: vi.fn(), onPrimaryAction: vi.fn(), onUpdateApplication: vi.fn(), onUpdateAssessment: vi.fn(),
    onUpdateInterview: vi.fn(), onViewChange: vi.fn(), ...overrides,
  };
}

describe("sidebar state transitions", () => {
  it("collapses, hides, restores compact and expands, saving each state", () => {
    const shell = () => render(() => AppShell(props()));
    call(byLabel(shell(), "Collapse sidebar")!.props.onClick);
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("compact");

    call(byLabel(shell(), "Hide side navigation")!.props.onClick);
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("hidden");
    expect(named(shell(), "NavigationButtons")).toBeUndefined();

    // Show restores the last visible state, not always expanded.
    call(byLabel(shell(), "Show side navigation")!.props.onClick);
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("compact");

    call(byLabel(shell(), "Expand sidebar")!.props.onClick);
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("expanded");
    expect(byLabel(shell(), "Resize side navigation")).toBeDefined();
  });

  it("restores compact after hiding it and reloading", () => {
    const shell = () => render(() => AppShell(props()));
    call(byLabel(shell(), "Collapse sidebar")!.props.onClick);
    call(byLabel(shell(), "Hide side navigation")!.props.onClick);

    host.slots = []; host.cleanups = []; // a reload
    call(byLabel(shell(), "Show side navigation")!.props.onClick);
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("compact");
    expect(byLabel(shell(), "Expand sidebar")).toBeDefined();
  });

  it.each([
    ["below 1280px", false, "side"],
    ["in top navigation", true, "top"],
  ] as const)("does not save show/hide %s", (_, isDesktop, navigationDisplayMode) => {
    desktop = isDesktop;
    const shell = () => render(() => AppShell(props({ navigationDisplayMode })));
    call(byLabel(shell(), `Hide ${navigationDisplayMode} navigation`)!.props.onClick);

    expect(byLabel(shell(), `Show ${navigationDisplayMode} navigation`)).toBeDefined();
    expect(storage.has(SIDEBAR_STATE_STORAGE_KEY)).toBe(false);
  });
});

describe("crossing 1280px", () => {
  it("keeps the row visible below 1280px and reapplies the saved state above it", () => {
    storage.set(SIDEBAR_STATE_STORAGE_KEY, "hidden");
    desktop = false;
    const shell = () => render(() => AppShell(props()));
    expect(named(shell(), "NavigationButtons")).toBeDefined();

    desktop = true; onMediaChange();
    expect(named(shell(), "NavigationButtons")).toBeUndefined();
    expect(byLabel(shell(), "Show side navigation")).toBeDefined();

    // Hiding the row is per visit and leaves the saved desktop state alone.
    storage.set(SIDEBAR_STATE_STORAGE_KEY, "compact");
    host.slots = [];
    desktop = false; shell();
    call(byLabel(shell(), "Hide side navigation")!.props.onClick);
    expect(named(shell(), "NavigationButtons")).toBeUndefined();
    desktop = true; onMediaChange();
    expect(byLabel(shell(), "Expand sidebar")).toBeDefined();
    expect(storage.get(SIDEBAR_STATE_STORAGE_KEY)).toBe("compact");
  });
});

describe("compact rail tooltips", () => {
  // Render the shell once to get the navigation element, then render that
  // component on its own so its hooks get a fresh host.
  function navigation(stored: string | null) {
    if (stored) storage.set(SIDEBAR_STATE_STORAGE_KEY, stored);
    const nav = named(render(() => AppShell(props())), "NavigationButtons")!;
    host.slots = []; host.cleanups = [];
    return () => render(() => (nav.type as (p: unknown) => unknown)(nav.props));
  }
  const target = { currentTarget: { matches: (selector: string) => selector === ":focus-visible", getBoundingClientRect: () => ({ right: 56, top: 100, height: 44 }) } };
  const tooltipText = (tree: unknown) => elements(tree).find(e => e.props["aria-hidden"] === "true" && e.type === "span" && String(e.props.className).includes("fixed"))?.props.children;

  it("shows on focus beside the icon, outside the rail, and hides on Escape", () => {
    const view = navigation("compact");
    const resumes = elements(view()).find(e => e.type === "button" && elements(e.props.children).some(c => c.props.children === "Resumes"))!;
    call(resumes.props.onFocus, target);
    const tooltip = elements(view()).find(e => e.type === "span" && String(e.props.className).includes("fixed"))!;
    expect(tooltip.props.children).toBe("Resumes");
    expect(tooltip.props.style).toEqual({ left: 68, top: 122 });

    call(listeners.get("keydown"), { key: "Escape", preventDefault: vi.fn() });
    expect(tooltipText(view())).toBeUndefined();
  });

  it("hides when an icon is clicked, since a tap never fires mouseleave", () => {
    const view = navigation("compact");
    const first = () => elements(view()).find(e => e.type === "button")!;
    call(first().props.onMouseEnter, target);
    expect(tooltipText(view())).toBe("Applications");

    call(first().props.onClick);
    expect(tooltipText(view())).toBeUndefined();
  });

  it("only shows on focus when the icon matches :focus-visible", () => {
    const view = navigation("compact");
    const first = () => elements(view()).find(e => e.type === "button")!;
    const matches = vi.fn().mockReturnValue(false);
    const focusTarget = { currentTarget: { ...target.currentTarget, matches } };
    call(first().props.onFocus, focusTarget);
    expect(matches).toHaveBeenCalledWith(":focus-visible");
    expect(tooltipText(view())).toBeUndefined();

    matches.mockReturnValue(true);
    call(first().props.onFocus, focusTarget);
    expect(tooltipText(view())).toBe("Applications");
  });

  it.each(["onMouseLeave", "onBlur"])("hides on %s after hovering", (handler) => {
    const view = navigation("compact");
    const first = () => elements(view()).find(e => e.type === "button")!;
    call(first().props.onMouseEnter, target);
    expect(tooltipText(view())).toBe("Applications");

    call(first().props[handler]);
    expect(tooltipText(view())).toBeUndefined();
  });

  it("clears a hovered tooltip when leaving compact mode and keeps it hidden on return", () => {
    storage.set(SIDEBAR_STATE_STORAGE_KEY, "compact");
    const shell = () => render(() => AppShell(props()));
    const nav = named(shell(), "NavigationButtons")!;
    const navSlots = host.slots; host.slots = [];
    const navigationView = (navProps: Record<string, unknown>) => render(() => (nav.type as (p: unknown) => unknown)(navProps));
    call(elements(navigationView(nav.props)).find(e => e.type === "button")!.props.onMouseEnter, target);
    expect(tooltipText(navigationView(nav.props))).toBe("Applications");

    // Re-render the shell narrow to get the row's props, keeping the nav's state.
    const navState = host.slots; host.slots = navSlots;
    desktop = false; onMediaChange();
    const narrowProps = named(shell(), "NavigationButtons")!.props;
    host.slots = navState;
    expect(tooltipText(navigationView(narrowProps))).toBeUndefined();

    host.slots = navSlots;
    desktop = true; onMediaChange();
    const compactProps = named(shell(), "NavigationButtons")!.props;
    expect(compactProps.isCompact).toBe(true);
    host.slots = navState;
    expect(tooltipText(navigationView(compactProps))).toBeUndefined();
  });

  it.each([
    ["the expanded sidebar", null, true],
    ["a compact state below 1280px", "compact", false],
  ])("does not show for %s", (_, stored, isDesktop) => {
    desktop = isDesktop;
    const view = navigation(stored);
    const first = elements(view()).find(e => e.type === "button")!;
    call(first.props.onMouseEnter, target);

    expect(tooltipText(view())).toBeUndefined();
  });
});

describe("page heading and navigation toggle (#327)", () => {
  // Which Tailwind position and left padding apply at a width: the class with
  // the largest matching breakpoint wins, as in Tailwind's CSS order.
  const breakpoints: Record<string, number> = { "": 0, sm: 640, md: 768, lg: 1024, xl: 1280 };
  function resolve(className: unknown, width: number, pattern: RegExp) {
    let best: { min: number; value: string } | undefined;
    for (const token of String(className).split(/\s+/)) {
      const [prefix, utility] = token.includes(":") ? token.split(":") : ["", token];
      const min = breakpoints[prefix];
      if (min === undefined || min > width || !pattern.test(utility)) continue;
      if (!best || min >= best.min) best = { min, value: utility };
    }
    return best?.value;
  }
  const positionAt = (className: unknown, width: number) => resolve(className, width, /^(static|relative|absolute|fixed|sticky)$/) ?? "static";
  const paddingAt = (className: unknown, width: number) => Number(/^pl-(\d+)$/.exec(resolve(className, width, /^pl-\d+$/) ?? "pl-0")![1]) * 4;

  function layout(tree: unknown, width: number) {
    const all = elements(tree);
    const toggle = all.find(e => e.props["data-navigation-toggle"])!;
    // The row around the h1 that carries the heading indent.
    const title = all.filter(e => e.type === "div" && /\bitems-center gap-3\b/.test(String(e.props.className)) &&
      elements(e.props.children).some(c => c.type === "h1")).at(-1)!;
    const container = all.find(e => String(e.props.className).includes("app-container"))!;
    const hasAside = all.some(e => e.type === "aside");
    return {
      toggle: positionAt(toggle.props.className, width),
      padding: paddingAt(title.props.className, width),
      // At xl a shown sidebar sits beside main, so the toggle is over the sidebar.
      sidebarBeside: width >= 1280 && hasAside &&
        String(container.props.className).split(/\s+/).includes("xl:flex-row"),
    };
  }

  // The toggle is 40px wide at 16px, so an indent of 48px keeps the heading clear.
  function expectHeadingClearOfToggle(state: ReturnType<typeof layout>) {
    expect(state.padding >= 48 || state.toggle !== "fixed" || state.sidebarBeside).toBe(true);
  }

  type Row = [string, boolean, "side" | "top", string | null, boolean, string, number];
  // [label, desktop, mode, saved state, click hide, toggle position, heading indent]
  const rows: Row[] = [
    ["below 1280, side, shown", false, "side", null, false, "absolute", 0],
    ["below 1280, side, hidden", false, "side", null, true, "fixed", 48],
    ["below 1280, top, shown", false, "top", null, false, "absolute", 0],
    ["below 1280, top, hidden", false, "top", null, true, "fixed", 48],
    ["1280 and up, side, expanded", true, "side", "expanded", false, "fixed", 0],
    ["1280 and up, side, compact", true, "side", "compact", false, "fixed", 0],
    ["1280 and up, side, hidden", true, "side", "hidden", false, "fixed", 48],
    ["1280 and up, top, shown", true, "top", null, false, "fixed", 48],
    ["1280 and up, top, hidden", true, "top", null, true, "fixed", 48],
  ];

  it.each(rows)("%s", (_, isDesktop, navigationDisplayMode, saved, clickHide, toggle, padding) => {
    desktop = isDesktop;
    if (saved) storage.set(SIDEBAR_STATE_STORAGE_KEY, saved);
    const shell = () => render(() => AppShell(props({ navigationDisplayMode })));
    if (clickHide) call(byLabel(shell(), `Hide ${navigationDisplayMode} navigation`)!.props.onClick);

    const tree = shell();
    for (const width of isDesktop ? [1280, 1440] : [768, 1024, 1279]) {
      const state = layout(tree, width);
      expect({ toggle: state.toggle, padding: state.padding }).toEqual({ toggle, padding });
      expectHeadingClearOfToggle(state);
    }
  });

  it("moves the toggle and the heading indent together when hiding and showing below 1280px", () => {
    desktop = false;
    const shell = () => render(() => AppShell(props()));
    const at1024 = () => layout(shell(), 1024);
    expect(at1024()).toMatchObject({ toggle: "absolute", padding: 0 });

    call(byLabel(shell(), "Hide side navigation")!.props.onClick);
    expect(at1024()).toMatchObject({ toggle: "fixed", padding: 48 });
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Showing while scrolled down would leave the focused toggle off screen.
    call(byLabel(shell(), "Show side navigation")!.props.onClick);
    expect(at1024()).toMatchObject({ toggle: "absolute", padding: 0 });
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it("does not scroll when showing the sidebar at 1280px and up, where the toggle stays pinned", () => {
    storage.set(SIDEBAR_STATE_STORAGE_KEY, "hidden");
    const shell = () => render(() => AppShell(props()));
    call(byLabel(shell(), "Show side navigation")!.props.onClick);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("checks positions with the largest matching breakpoint", () => {
    expect(positionAt("absolute xl:fixed", 1279)).toBe("absolute");
    expect(positionAt("xl:fixed absolute", 1280)).toBe("fixed");
    expect(paddingAt("md:pl-12 xl:pl-0", 1024)).toBe(48);
    expect(paddingAt("md:pl-12 xl:pl-0", 1440)).toBe(0);
    expect(paddingAt("max-md:pl-12 focus:pl-12", 1024)).toBe(0);
  });
});
