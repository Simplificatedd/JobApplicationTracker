import type { ComponentProps, ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_USER_SETTINGS } from "../../lib/domain";
import type { Application } from "../../types/application";
import type { TablePreferences } from "../../types/tablePreferences";
import { ApplicationDetailPanel } from "./ApplicationDetailPanel";
import { ApplicationsPage } from "./ApplicationsPage";
import { ApplicationsToolbar } from "./ApplicationsToolbar";
import { ApplicationsTable, DEFAULT_COLUMN_WIDTHS } from "./ApplicationsTable";
import { getNotice, showNotice } from "../../components/AppNotice";
import {
  DEFAULT_APPLICATION_FILTERS,
  DEFAULT_SORT_STATE,
} from "./applicationFilters";

// Run the page's handlers and effects; let its children use real React during
// static rendering, following the hook-host pattern in the sidebar tests.
const host = vi.hoisted(() => ({ active: false, cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[] }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState(initial: unknown) {
      if (!host.active) return react.useState(initial);
      const i = host.cursor++;
      if (!(i in host.slots)) host.slots[i] = typeof initial === "function" ? initial() : initial;
      return [host.slots[i], (value: unknown) => { host.slots[i] = typeof value === "function" ? value(host.slots[i]) : value; }];
    },
    useMemo(calculate: () => unknown, deps: unknown[]) {
      if (!host.active) return react.useMemo(calculate, deps);
      const i = host.cursor++;
      const previous = host.slots[i] as { deps: unknown[]; value: unknown } | undefined;
      if (previous && deps.every((value, index) => Object.is(value, previous.deps[index]))) return previous.value;
      const value = calculate();
      host.slots[i] = { deps, value };
      return value;
    },
    useEffect(effect: () => void, deps: unknown[]) {
      if (!host.active) return react.useEffect(effect, deps);
      const i = host.cursor++;
      const previous = host.slots[i] as unknown[] | undefined;
      if (previous && deps.every((value, index) => Object.is(value, previous[index]))) return;
      host.slots[i] = deps;
      host.effects.push(effect);
    },
  };
});

const titleMatch: Application = {
  id: "title",
  company: "Example Company",
  jobTitle: "Software Engineer",
  jobDescription: "Build web applications.",
  status: "Awaiting Response",
  workMode: "unknown",
  jobType: "internship",
  followUpNeeded: false,
  interviewProctored: false,
  priority: "medium",
  contactsCount: 0,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const descriptionMatch: Application = {
  ...titleMatch,
  id: "description",
  jobTitle: "Platform Intern",
  jobDescription: "Support the software team.",
  updatedAt: "2026-09-02T00:00:00.000Z",
};
const tablePreferences: TablePreferences = {
  columnWidths: {},
  filters: DEFAULT_APPLICATION_FILTERS,
  needsAttentionOnly: false,
  searchQuery: "software",
  sort: DEFAULT_SORT_STATE,
  visibleApplicationColumns: DEFAULT_USER_SETTINGS.visibleApplicationColumns,
};

function mountPage(
  overrides: Partial<ComponentProps<typeof ApplicationsPage>> = {},
) {
  host.slots = [];
  const element = (
    <ApplicationsPage
      activities={[]}
      assessments={[]}
      assessmentActions={{
        addAssessment: vi.fn(),
        updateAssessment: vi.fn(),
        deleteAssessment: vi.fn(),
        convertInterviewToAssessment: vi.fn(),
      }}
      addContact={vi.fn()}
      addInterview={vi.fn()}
      applications={[descriptionMatch, titleMatch]}
      archiveApplication={vi.fn()}
      contacts={[]}
      coverLetters={[]}
      deleteApplication={vi.fn()}
      deleteContact={vi.fn()}
      deleteInterview={vi.fn()}
      enableDeleteActiveApplications={false}
      getResumeFile={vi.fn()}
      getCoverLetterFile={vi.fn()}
      interviews={[]}
      restoreApplication={vi.fn()}
      resumes={[]}
      settings={DEFAULT_USER_SETTINGS}
      tablePreferences={tablePreferences}
      resetTablePreferences={vi.fn()}
      updateContact={vi.fn()}
      updateInterview={vi.fn()}
      updateApplication={vi.fn()}
      updateSettings={vi.fn()}
      updateTablePreferences={vi.fn()}
      {...overrides}
    />
  );
  const props = { ...element.props } as ComponentProps<typeof ApplicationsPage>;
  const render = () => {
    host.cursor = 0;
    host.active = true;
    let tree;
    try {
      tree = ApplicationsPage(props);
    } finally {
      host.active = false;
    }
    host.effects.splice(0).forEach((effect) => effect());
    return tree;
  };
  return { props, render };
}

function toolbar(tree: ReturnType<typeof ApplicationsPage>) {
  return tree.props.children.find((child: ReactElement) => child?.type === ApplicationsToolbar)
    .props as ComponentProps<typeof ApplicationsToolbar>;
}

function renderPage(
  query: string,
  overrides: Partial<ComponentProps<typeof ApplicationsPage>> = {},
) {
  const page = mountPage(overrides);
  toolbar(page.render()).onSearchQueryChange!(query);
  return renderToStaticMarkup(page.render());
}

describe("active filter chips (#320)", () => {
  // Walks the rendered element tree, as the page renders without a DOM.
  const walk = (node: unknown): ReactElement[] => {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const element = node as ReactElement<{ children?: unknown }>;
    return [element, ...walk(element.props.children)];
  };
  const chipButtons = (tree: unknown) =>
    walk(tree).filter((element) => element.type === "button" && String((element.props as { "aria-label"?: string })["aria-label"]).startsWith("Remove filter "));

  it("shows each active filter as a chip and removes only the clicked one", () => {
    const page = mountPage({
      tablePreferences: {
        ...tablePreferences,
        filters: { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Offered", "Rejected"], jobType: "internship" },
        needsAttentionOnly: true,
      },
    });
    const labels = (tree: unknown) => chipButtons(tree).map((button) => (button.props as { "aria-label": string })["aria-label"]);

    expect(labels(page.render())).toEqual([
      "Remove filter Needs attention",
      "Remove filter Job type: Internship",
      "Remove filter Status: Offered",
      "Remove filter Status: Rejected",
    ]);
    const offered = chipButtons(page.render()).find((button) => (button.props as { "aria-label": string })["aria-label"].endsWith("Status: Offered"))!;
    (offered.props as { onClick: (event: unknown) => void }).onClick({ currentTarget: { closest: () => null } });
    expect(labels(page.render())).toEqual([
      "Remove filter Needs attention",
      "Remove filter Job type: Internship",
      "Remove filter Status: Rejected",
    ]);
    expect(renderToStaticMarkup(page.render())).toContain('aria-label="Active filters"');
  });
});

describe("application search results in the table", () => {
  it("displays title matches before newer description-only matches", () => {
    const html = renderPage("software");
    expect(html.indexOf(titleMatch.jobTitle)).toBeGreaterThan(-1);
    expect(html.indexOf(descriptionMatch.jobTitle)).toBeGreaterThan(-1);
    expect(html.indexOf(titleMatch.jobTitle)).toBeLessThan(
      html.indexOf(descriptionMatch.jobTitle),
    );
  });

  it("keeps the selected sort for equally relevant matches", () => {
    const newer = {
      ...titleMatch,
      id: "newer",
      company: "Newer Company",
      updatedAt: descriptionMatch.updatedAt,
    };
    const html = renderPage("software", { applications: [titleMatch, newer] });
    expect(html.indexOf(newer.company)).toBeLessThan(
      html.indexOf(titleMatch.company),
    );
  });

  it("uses the selected sort for blank searches", () => {
    const html = renderPage("   ");
    expect(html.indexOf(descriptionMatch.jobTitle)).toBeLessThan(
      html.indexOf(titleMatch.jobTitle),
    );
  });

  it("narrows visible rows and displays the no-results state", () => {
    const html = renderPage("engineer");
    expect(html).toContain(titleMatch.jobTitle);
    expect(html).not.toContain(descriptionMatch.jobTitle);
    expect(renderPage("accounting")).toContain("No matching applications");
  });

  const archivedMatch: Application = {
    ...titleMatch,
    id: "archived",
    jobTitle: "Archived Software Engineer",
    archivedAt: "2026-09-03T00:00:00.000Z",
  };
  const archivedBadge = /rounded-full[^"]*">Archived<\/span>/;

  const total = { ...tablePreferences, includeArchived: true };

  it.each([
    ["active", "", false],
    ["active", "software", false],
    ["archive", "", true],
    ["archive", "software", true],
  ] as const)(
    "keeps the %s view to its own section (search %j)",
    (viewMode, query, showsArchived) => {
      const html = renderPage(query, {
        applications: [archivedMatch, descriptionMatch],
        viewMode,
      });
      expect(html.includes(archivedMatch.jobTitle)).toBe(showsArchived);
      expect(html.includes(descriptionMatch.jobTitle)).toBe(!showsArchived);
      expect(html).not.toMatch(archivedBadge);
    },
  );

  it.each(["", "software"])(
    "lists and searches archived entries under Total (search %j)",
    (query) => {
      const html = renderPage(query, {
        applications: [archivedMatch, descriptionMatch],
        tablePreferences: total,
      });
      expect(html).toContain(archivedMatch.jobTitle);
      expect(html).toContain(descriptionMatch.jobTitle);
      expect(html).toMatch(archivedBadge);
      expect(html).toContain("Total applications");
    },
  );

  it("shows the Active/Total toggle only in the active view", () => {
    expect(renderPage("", { tablePreferences: total })).toContain(
      'aria-label="Applications shown"',
    );
    const archive = renderPage("", {
      applications: [archivedMatch, descriptionMatch],
      tablePreferences: total,
      viewMode: "archive",
    });
    expect(archive).not.toContain('aria-label="Applications shown"');
    expect(archive).not.toContain(descriptionMatch.jobTitle);
  });

  it("no longer offers a separate search scope", () => {
    expect(renderPage("software")).not.toContain("Active and archived");
  });

  it("finds applications by company name", () => {
    const html = renderPage("example company", {
      applications: [descriptionMatch, { ...titleMatch, company: "Other Co" }],
    });
    expect(html).toContain(descriptionMatch.jobTitle);
    expect(html).not.toContain(titleMatch.jobTitle);
  });

  it("explains which applications a search looked through", () => {
    expect(renderPage("accounting", { tablePreferences: total })).toContain(
      "No active or archived applications match",
    );
    expect(renderPage("accounting")).toContain(
      "No applications match that company",
    );
  });

  it("composes cross-archive search with status filters", () => {
    const html = renderPage("software", {
      applications: [
        { ...archivedMatch, status: "Rejected" },
        { ...titleMatch, status: "Awaiting Response" },
      ],
      tablePreferences: {
        ...total,
        filters: { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Rejected"] },
      },
    });
    expect(html).toContain(archivedMatch.jobTitle);
    expect(html).not.toContain(`>${titleMatch.jobTitle}<`);
  });

  it("composes search with status filters", () => {
    const html = renderPage("software", {
      applications: [{ ...titleMatch, status: "Rejected" }, descriptionMatch],
      tablePreferences: {
        ...tablePreferences,
        filters: { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Awaiting Response"] },
      },
    });
    expect(html).toContain(descriptionMatch.jobTitle);
    expect(html).not.toContain(titleMatch.jobTitle);
  });

  it("composes search with needs-attention focus", () => {
    const html = renderPage("software", {
      applications: [
        titleMatch,
        { ...descriptionMatch, followUpNeeded: true, followUpDate: "2020-01-01" },
      ],
      tablePreferences: { ...tablePreferences, needsAttentionOnly: true },
    });
    expect(html).toContain(descriptionMatch.jobTitle);
    expect(html).not.toContain(titleMatch.jobTitle);
  });

  it.each(["active", "archive"] as const)(
    "treats whitespace as an empty search in the %s empty state",
    (viewMode) => {
      const html = renderPage("   ", { applications: [], viewMode });
      expect(html).toContain(
        viewMode === "archive" ? "No archived applications" : "No applications yet",
      );
      expect(html).not.toContain("No matching applications");
    },
  );
});

describe("upcoming events", () => {
  function tableProps(node: unknown): ComponentProps<typeof ApplicationsTable> | undefined {
    if (Array.isArray(node)) return node.map(tableProps).find(Boolean);
    if (!node || typeof node !== "object" || !("props" in node)) return undefined;
    const element = node as ReactElement<{ children?: unknown }>;
    return element.type === ApplicationsTable
      ? (element.props as unknown as ComponentProps<typeof ApplicationsTable>)
      : tableProps(element.props.children);
  }

  it("works them out per data change, not per search keystroke", () => {
    const followUp = { ...descriptionMatch, followUpNeeded: true, followUpDate: "2026-11-20" };
    const page = mountPage({ applications: [titleMatch, followUp], now: new Date(2026, 10, 2, 12, 0) });
    const first = tableProps(page.render())!.upcomingEvents!;
    expect(first.get(followUp.id)).toBeDefined();

    toolbar(page.render()).onSearchQueryChange!("software");
    expect(tableProps(page.render())!.upcomingEvents).toBe(first);

    page.props.applications = [titleMatch];
    expect(tableProps(page.render())!.upcomingEvents).not.toBe(first);
  });
});

describe("remembered table view", () => {
  it.each([true, false])("starts with an empty search when remembering is %s", (rememberTableState) => {
    const page = mountPage({
      settings: { ...DEFAULT_USER_SETTINGS, rememberTableState },
      tablePreferences: { ...tablePreferences, searchQuery: "accounting" },
    });
    const tree = page.render();
    expect(toolbar(tree).searchQuery).toBe("");
    const html = renderToStaticMarkup(tree);
    expect(html).toContain(titleMatch.jobTitle);
    expect(html).toContain(descriptionMatch.jobTitle);
  });

  it("keeps search through cloud updates, but clears it on view switches and remount", () => {
    const page = mountPage();
    toolbar(page.render()).onSearchQueryChange!("engineer");
    page.props.tablePreferences = { ...tablePreferences, searchQuery: "remote search" };
    expect(toolbar(page.render()).searchQuery).toBe("engineer");
    page.props.viewMode = "archive";
    page.render();
    expect(toolbar(page.render()).searchQuery).toBe("");

    expect(toolbar(mountPage(page.props).render()).searchQuery).toBe("");
  });

  it("remembers other preferences while saving an empty search and avoids saving on keystrokes", () => {
    const updateTablePreferences = vi.fn();
    const preferences: TablePreferences = {
      ...tablePreferences,
      columnWidths: { jobTitle: 320 },
      filters: { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Rejected"] },
      includeArchived: true,
      needsAttentionOnly: true,
      sort: { column: "company", direction: "ascending" },
    };
    const page = mountPage({ tablePreferences: preferences, updateTablePreferences });
    const tree = page.render();
    expect(toolbar(tree)).toMatchObject({
      filters: preferences.filters,
      needsAttentionOnly: true,
      sort: preferences.sort,
    });
    expect(updateTablePreferences).toHaveBeenCalledExactlyOnceWith({
      ...preferences,
      columnWidths: expect.objectContaining(preferences.columnWidths),
      searchQuery: "",
    });

    toolbar(tree).onSearchQueryChange!("engineer");
    toolbar(page.render()).onSearchQueryChange!("software");
    toolbar(page.render()).onFilterChange!({ company: "Example Company" });
    page.render();
    expect(updateTablePreferences).toHaveBeenCalledTimes(2);
    expect(updateTablePreferences).toHaveBeenLastCalledWith(expect.objectContaining({
      searchQuery: "",
      filters: { ...preferences.filters, company: "Example Company" },
    }));
  });

  it("does not save preferences when remembering is disabled", () => {
    const updateTablePreferences = vi.fn();
    const page = mountPage({
      settings: { ...DEFAULT_USER_SETTINGS, rememberTableState: false },
      updateTablePreferences,
    });
    toolbar(page.render()).onSearchQueryChange!("engineer");
    page.render();
    expect(updateTablePreferences).not.toHaveBeenCalled();
  });
});

describe("applications page on narrow screens", () => {
  it("pairs the summary metrics at every width below xl", () => {
    expect(renderPage("")).toContain(
      'class="grid grid-cols-2 gap-3 max-md:gap-2 xl:grid-cols-4 xl:shrink-0"',
    );
  });

  it("keeps each metric's label and toggle on one line on short desktop windows", () => {
    expect(renderPage("")).toMatch(/class="flex min-h-\[26px\][^"]*short:flex-nowrap"/);
  });

  it("keeps the scoped metric's label for screen readers but hides it beside the toggle on phones", () => {
    const html = renderPage("");

    expect(html).toMatch(/<span class="[^"]*\bmax-sm:sr-only\b[^"]*">Active<\/span>/);
    // Metrics without a toggle keep their visible label at every width.
    expect(html).toMatch(/<span class="(?![^"]*sr-only)min-w-0 truncate text-sm font-medium text-muted[^"]*">Needs attention<\/span>/);
  });

  it("renders compact cards that switch layout by container width", () => {
    const html = renderPage("");

    expect(html).toContain('class="hidden gap-3 p-3 md:grid lg:grid-cols-2 xl:hidden"');
    expect(html).toContain('class="application-card ');
    expect(html).toContain('class="application-card-fields ');
    expect(html).toContain('class="application-card-field min-w-0"');
  });

  it("keeps the contacts button at its natural width in card rows", () => {
    // Card values stretch to their column so long text truncates; the
    // contacts button opts out so it does not become a full-width bar.
    expect(renderPage("")).toMatch(
      /<button [^>]*class="[^"]*\bjustify-self-start\b[^"]*"[^>]*><svg[^>]*lucide-message-square-text/,
    );
  });

  it("offers Columns inline at every toolbar width, but not on phones", () => {
    const html = renderPage("");

    expect(html).toContain('class="applications-toolbar-columns-inline min-w-0 max-md:hidden"');
    expect(html).not.toContain("applications-toolbar-footer");
    expect(html.match(/<span class="truncate">Columns<\/span>/g)).toHaveLength(1);
  });
});

it("resets only column widths from the toolbar when resizing is enabled", () => {
  const page = mountPage({
    settings: { ...DEFAULT_USER_SETTINGS, enableDraggableColumnWidths: true },
    tablePreferences: { ...tablePreferences, columnWidths: { company: 400 } },
  });
  toolbar(page.render()).onSearchQueryChange!("engineer");
  toolbar(page.render()).onResetColumnWidths!();
  const tree = page.render();
  const table = tree.props.children.find((child: ReactElement) => child?.type === ApplicationsTable);
  expect(table.props.columnWidths).toEqual(DEFAULT_COLUMN_WIDTHS);
  expect(toolbar(tree).searchQuery).toBe("engineer");
  expect(page.props.resetTablePreferences).not.toHaveBeenCalled();

  const disabled = mountPage({ settings: { ...DEFAULT_USER_SETTINGS, enableDraggableColumnWidths: false } });
  expect(toolbar(disabled.render()).onResetColumnWidths).toBeUndefined();
});

describe("archive and restore notices (#318)", () => {
  it("says what was archived with an Undo that restores it, and says what was restored", async () => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("document", { querySelectorAll: () => [] });
    const archiveApplication = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const restoreApplication = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const page = mountPage({ archiveApplication, restoreApplication });
    const table = () => page.render().props.children.find((child: ReactElement) => child?.type === ApplicationsTable).props as ComponentProps<typeof ApplicationsTable>;

    await table().onArchiveApplication!(titleMatch.id);
    expect(getNotice()?.message).toBe(`Archived “${titleMatch.jobTitle}”.`);
    expect(getNotice()?.action?.label).toBe("Undo");
    await getNotice()?.action?.onClick();
    expect(restoreApplication).toHaveBeenCalledWith(titleMatch.id);

    await table().onRestoreApplication!(titleMatch.id);
    expect(getNotice()).toMatchObject({ message: `Restored “${titleMatch.jobTitle}”.`, action: undefined });
    vi.unstubAllGlobals();
  });

  it("shows nothing when archiving fails", async () => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("document", { querySelectorAll: () => [] });
    showNotice("Earlier notice.");
    const page = mountPage({ archiveApplication: vi.fn().mockResolvedValue({ ok: false, error: "Offline" }) });
    const table = page.render().props.children.find((child: ReactElement) => child?.type === ApplicationsTable).props as ComponentProps<typeof ApplicationsTable>;

    await table.onArchiveApplication!(titleMatch.id);
    expect(getNotice()?.message).toBe("Earlier notice.");
    vi.unstubAllGlobals();
  });
});

describe("applications page on phones", () => {
  const phoneRows = (html: string) =>
    /<ul class="divide-y divide-border md:hidden">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
  const rowTexts = (html: string) =>
    [...phoneRows(html).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) =>
      match[1].replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/^\||\|$/g, ""),
    );

  it("shows title, status, company and details as read-only rows", () => {
    const html = renderPage("", {
      applications: [
        { ...titleMatch, dateApplied: "2026-10-20", location: "Singapore", workMode: "hybrid" },
      ],
    });

    expect(rowTexts(html)).toEqual([
      "Software Engineer|Awaiting Response|Example Company|Applied 20 Oct 2026 · Singapore · Hybrid",
    ]);
    expect(phoneRows(html)).not.toMatch(/<(input|select)|role="menu/);
  });

  it("leaves out the company line and other missing optional fields", () => {
    const html = renderPage("", {
      applications: [{ ...titleMatch, company: "" }],
    });

    expect(rowTexts(html)).toEqual(["Software Engineer|Awaiting Response"]);
  });

  it("shows the next event with its own scheduled time", () => {
    const html = renderPage("", {
      applications: [{ ...titleMatch, status: "Interviewing" }],
      interviews: [
        {
          id: "interview-1",
          applicationId: titleMatch.id,
          dateTime: "2026-11-05T14:30",
          mode: "video",
          proctored: false,
          round: 1,
          type: "technical-interview",
          createdAt: titleMatch.createdAt,
          updatedAt: titleMatch.updatedAt,
        },
      ],
      now: new Date(2026, 10, 2, 12, 0),
    });

    expect(rowTexts(html)[0]).toContain("Interview · 05 Nov 2026, 02:30 pm");
  });

  it("finds the next event beyond the attention window and with interview attention off", () => {
    const html = renderPage("", {
      applications: [{ ...titleMatch, status: "Interviewing", followUpDate: "2026-11-20" }],
      interviews: [
        {
          id: "interview-1",
          applicationId: titleMatch.id,
          dateTime: "2026-11-30T09:00",
          mode: "video",
          proctored: false,
          round: 1,
          type: "technical-interview",
          createdAt: titleMatch.createdAt,
          updatedAt: titleMatch.updatedAt,
        },
      ],
      now: new Date(2026, 10, 2, 12, 0),
      settings: { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3, includeUpcomingInterviewsInAttention: false },
    });

    expect(rowTexts(html)[0]).toContain("Follow up · 20 Nov 2026");
  });

  it("shows no event for archived applications", () => {
    const html = renderPage("engineer", {
      applications: [{ ...titleMatch, archivedAt: "2026-10-01T00:00:00.000Z", followUpDate: "2026-11-20" }],
      now: new Date(2026, 10, 2, 12, 0),
      tablePreferences: { ...tablePreferences, includeArchived: true },
    });

    expect(rowTexts(html)[0]).not.toContain("Follow up");
  });

  it("explains an empty list filtered only by company", () => {
    const html = renderPage("", {
      tablePreferences: {
        ...tablePreferences,
        searchQuery: "",
        filters: { ...DEFAULT_APPLICATION_FILTERS, company: "Nobody Inc" },
      },
    });

    expect(html).toContain("No applications match these filters");
  });

  it("marks archived rows under Total", () => {
    const html = renderPage("engineer", {
      applications: [{ ...titleMatch, archivedAt: "2026-10-01T00:00:00.000Z" }],
      tablePreferences: { ...tablePreferences, includeArchived: true },
    });

    expect(rowTexts(html)[0]).toContain("Archived");
  });

  it.each([
    ["no applications", { applications: [] }, "No applications yet"],
    ["no archived applications", { applications: [], viewMode: "archive" as const }, "No archived applications"],
    [
      "filters with no match",
      {
        tablePreferences: {
          ...tablePreferences,
          searchQuery: "",
          filters: { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Offered" as const] },
        },
      },
      "No applications match these filters",
    ],
  ])("explains an empty list with %s", (_case, overrides, title) => {
    expect(renderPage("", overrides)).toContain(title);
  });

  it("explains an empty search", () => {
    expect(renderPage("zzzz")).toContain("No matching applications");
  });

  it("offers sorting beside Filters", () => {
    expect(renderPage("")).toMatch(/<div class="min-w-0 md:hidden"><div[\s\S]*?Sort applications/);
  });
});

describe("compact phone summary", () => {
  const summary = (html: string) => {
    const start = html.indexOf("<section");
    return html.slice(start, html.indexOf("</section>", start));
  };
  const classesOf = (html: string, pattern: RegExp) =>
    [...html.matchAll(pattern)].map((match) => match[1].split(" "));

  it("puts each value beside its label with tighter spacing below md", () => {
    const tiles = classesOf(summary(renderPage("")), /<(?:div|button)\b[^>]*\sclass="(surface-panel[^"]*)"/g);

    expect(tiles).toHaveLength(4);
    for (const classes of tiles) {
      expect(classes).toEqual(expect.arrayContaining([
        "px-4", "py-3", "max-md:flex", "max-md:flex-wrap", "max-md:px-3", "max-md:py-2",
      ]));
    }
  });

  it("shrinks values and lets labels wrap on phones only", () => {
    const html = summary(renderPage(""));
    const values = classesOf(html, /<span class="(mt-1 text-2xl[^"]*)"/g);
    const labels = classesOf(html, /<span class="(min-w-0 truncate[^"]*)"/g);

    expect(values).toHaveLength(4);
    for (const classes of values) expect(classes).toEqual(expect.arrayContaining(["text-2xl", "max-md:text-xl", "max-md:mt-0"]));
    expect(labels).toHaveLength(4);
    for (const classes of labels) expect(classes).toEqual(expect.arrayContaining(["truncate", "max-md:whitespace-normal"]));
  });

  it("keeps all four values, their labels and the count scope toggle", () => {
    const html = summary(renderPage(""));

    for (const label of ["Needs attention", "Upcoming interviews", "Open assessments"]) expect(html).toContain(`>${label}</span>`);
    expect(html).toContain('aria-label="Applications shown"');
    expect(html.match(/text-2xl/g)).toHaveLength(4);
  });
});

describe("phone list toolbar", () => {
  const classesOf = (html: string, marker: string) => {
    const index = html.indexOf(marker);
    const tagStart = html.lastIndexOf("<", index);
    return (/class="([^"]*)"/.exec(html.slice(tagStart, html.indexOf(">", index) + 1))?.[1] ?? "").split(" ");
  };

  it("gives search, Filters and sort 44px on phones and keeps 40px from md", () => {
    const html = renderPage("");
    // The sort and filter selects share one select style.
    const selects = [...html.matchAll(/<select class="([^"]*appearance-none[^"]*)"/g)].map((match) => match[1].split(" "));

    expect(selects.length).toBeGreaterThan(0);
    for (const classes of [
      classesOf(html, 'type="search"'),
      classesOf(html, 'aria-haspopup="dialog"'),
      ...selects,
    ]) {
      expect(classes).toEqual(expect.arrayContaining(["h-10", "max-md:h-11"]));
    }
  });
});

describe("application entries across layouts (#217)", () => {
  it("marks the phone row, card and table row of each application for focus fallback", () => {
    const html = renderPage("");
    for (const id of [titleMatch.id, descriptionMatch.id]) {
      const marked = html.match(new RegExp(`<(\\w+)[^>]*data-application-id="${id}"`, "g")) ?? [];
      expect(marked.map((tag) => tag.slice(1, tag.indexOf(" "))).sort()).toEqual(["button", "button", "button"]);
    }
  });
});

// A button inside another button, found by opening a second one before the first closes.
function hasNestedButton(html: string) {
  let depth = 0;
  for (const [tag] of html.matchAll(/<\/?button\b/g)) {
    depth += tag === "<button" ? 1 : -1;
    if (depth > 1) return true;
  }
  return false;
}

describe("table rows keep table semantics (#301)", () => {
  const html = renderPage("");
  const tbody = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"));

  it("leaves rows as plain table rows that are not tab stops", () => {
    const rows = tbody.match(/<tr\b[^>]*>/g) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).not.toMatch(/role=|tabindex=/);
    }
  });

  it("opens details from a full-width job title button with an inside focus outline", () => {
    const title = tbody.match(new RegExp(`<button[^>]*aria-label="Open details for ${titleMatch.jobTitle}"[^>]*>`))?.[0] ?? "";
    expect(title).toContain(`data-application-id="${titleMatch.id}"`);
    expect(title).toContain("w-full min-w-0");
    expect(title).toContain("focus-visible:-outline-offset-2");
  });

  it("nests no button inside another button", () => {
    expect(hasNestedButton(tbody)).toBe(false);
  });
});

describe("application cards keep their own semantics (#301)", () => {
  const html = renderPage("");
  const cards = html.match(/<article class="application-card[\s\S]*?<\/article>/g) ?? [];

  it("leaves cards as plain articles that are not tab stops", () => {
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.slice(0, card.indexOf(">"))).not.toMatch(/role=|tabindex=/);
    }
  });

  it("opens details from a full-width job title button and nests no buttons", () => {
    const card = cards.find((item) => item.includes(titleMatch.jobTitle)) ?? "";
    const title = card.match(new RegExp(`<button[^>]*aria-label="Open details for ${titleMatch.jobTitle}"[^>]*>`))?.[0] ?? "";
    expect(title).toContain(`data-application-id="${titleMatch.id}"`);
    expect(title).toContain("w-full min-w-0");
    for (const item of cards) expect(hasNestedButton(item)).toBe(false);
  });
});

describe("detail panel actions", () => {
  type Panel = ComponentProps<typeof ApplicationDetailPanel>;

  function detailPanel(node: unknown): Panel | undefined {
    if (Array.isArray(node)) return node.map(detailPanel).find(Boolean);
    if (!node || typeof node !== "object" || !("props" in node)) return undefined;
    const element = node as ReactElement<{ children?: unknown }>;
    return element.type === ApplicationDetailPanel
      ? (element.props as unknown as Panel)
      : detailPanel(element.props.children);
  }

  function openPanel(overrides: Partial<ComponentProps<typeof ApplicationsPage>>) {
    const page = mountPage({ openApplicationId: titleMatch.id, ...overrides });
    page.render(); // runs the effect that opens the requested application
    return page;
  }

  it.each([
    ["archiving", "onArchive", "archiveApplication"],
    ["restoring", "onRestore", "restoreApplication"],
    ["deleting", "onDelete", "deleteApplication"],
  ] as const)("closes the panel after %s succeeds", async (_, handler, prop) => {
    const action = vi.fn().mockResolvedValue({ ok: true });
    const page = openPanel({ [prop]: action });

    await expect(detailPanel(page.render())![handler](titleMatch.id)).resolves.toEqual({ ok: true });
    expect(action).toHaveBeenCalledWith(titleMatch.id);
    expect(detailPanel(page.render())).toBeUndefined();
  });

  it("keeps the panel open when archiving fails", async () => {
    const failure = { ok: false, error: "Could not archive" };
    const page = openPanel({ archiveApplication: vi.fn().mockResolvedValue(failure) });

    await expect(detailPanel(page.render())!.onArchive(titleMatch.id)).resolves.toEqual(failure);
    expect(detailPanel(page.render())?.application.id).toBe(titleMatch.id);
  });
});

describe("Show full job titles setting (#273)", () => {
  const wrapClass = "[[data-full-job-titles=true]_&amp;]:whitespace-normal";
  const titleTags = (html: string) =>
    [...html.matchAll(/<span class="[^"]*\btruncate\b[^"]*font-semibold[^"]*">Software Engineer</g)].map((match) => match[0]);

  it("cuts titles off by default and wraps them when switched on", () => {
    const off = renderPage("", { applications: [titleMatch] });
    const on = renderPage("", {
      applications: [titleMatch],
      settings: { ...DEFAULT_USER_SETTINGS, showFullJobTitles: true },
    });

    expect(off).toContain('data-full-job-titles="false"');
    expect(on).toContain('data-full-job-titles="true"');
    // The phone row and the desktop table cell both carry the wrap rule.
    expect(titleTags(on)).toHaveLength(2);
    expect(titleTags(on).every((tag) => tag.includes(wrapClass))).toBe(true);
  });

  it("lines the desktop Archived badge up with a wrapped title's first line (#275)", () => {
    const html = renderPage("", {
      applications: [{ ...titleMatch, archivedAt: "2026-09-03T00:00:00.000Z" }],
      settings: { ...DEFAULT_USER_SETTINGS, showFullJobTitles: true },
      tablePreferences: { ...tablePreferences, includeArchived: true },
    });
    const wrapper = /<span class="(flex min-w-0 items-center gap-2[^"]*)"><button[^>]*><span[^>]*>Software Engineer<\/span><\/button><span[^>]*>Archived</.exec(html);

    expect(wrapper?.[1]).toContain("[[data-full-job-titles=true]_&amp;]:items-start");
  });
});

describe("summary tile colours (#256)", () => {
  const valueClasses = (html: string) =>
    [...html.matchAll(/<span class="mt-1 text-2xl[^"]*?(text-(?:foreground|warning|info))">([^<]*)<\/span>/g)].map(
      (match) => `${match[2]}:${match[1]}`,
    );

  it("shows zero counts in the neutral colour", () => {
    expect(valueClasses(renderPage(""))).toEqual([
      "2:text-foreground",
      "0:text-foreground",
      "0:text-foreground",
      "0:text-foreground",
    ]);
  });

  it("keeps the info colour for a count above zero", () => {
    const html = renderPage("", {
      interviews: [
        { id: "interview", applicationId: titleMatch.id, dateTime: "2999-01-01T09:00" } as never,
      ],
    });

    expect(valueClasses(html)[2]).toBe("1:text-info");
  });
});

describe("Needs attention tile (#256)", () => {
  const tiles = (tree: ReturnType<typeof ApplicationsPage>) =>
    tree.props.children[0].props.children as ReactElement<{
      label: string;
      onPressedChange?: (pressed: boolean) => void;
      pressed?: boolean;
    }>[];
  const attentionTile = (tree: ReturnType<typeof ApplicationsPage>) =>
    tiles(tree).find((tile) => tile.props.label === "Needs attention")!;

  it("is a toggle button and the other stats are not", () => {
    const html = renderPage("");

    expect(html).toMatch(/<button aria-pressed="false" type="button" class="surface-panel[^"]*aria-pressed:border-primary[^"]*"><span[^>]*><span[^>]*>Needs attention</);
    expect(html.match(/<button aria-pressed="(?:true|false)" type="button" class="surface-panel/g)).toHaveLength(1);
    expect(html).not.toMatch(/<button[^>]*>(?:<span[^>]*>)+(?:Upcoming interviews|Open assessments)</);
  });

  it("turns the Needs attention filter on and off, in step with the Filters dialog", () => {
    const page = mountPage();
    let tree = page.render();

    expect(attentionTile(tree).props.pressed).toBe(false);
    attentionTile(tree).props.onPressedChange!(true);
    tree = page.render();
    expect(attentionTile(tree).props.pressed).toBe(true);
    expect(toolbar(tree).needsAttentionOnly).toBe(true);

    toolbar(tree).onNeedsAttentionOnlyChange!(false);
    tree = page.render();
    expect(attentionTile(tree).props.pressed).toBe(false);
  });

  it("leaves out reminders dismissed in the bell (#344)", () => {
    const overdue = { ...titleMatch, followUpDate: "2026-09-01" };
    const now = new Date("2026-09-10T12:00:00");
    const count = (dismissedNotificationIds: string[]) =>
      mountPage({ applications: [overdue], dismissedNotificationIds, now }).render();
    const value = (tree: ReturnType<typeof ApplicationsPage>) =>
      (attentionTile(tree).props as { value?: string }).value;

    expect(value(count([]))).toBe("1");
    expect(value(count(["follow_up:title:2026-09-01"]))).toBe("0");
  });
});

describe("result count line (#257)", () => {
  // The first button in the tree whose text is `text`.
  function buttonProps(node: unknown, text: string): { onClick: () => void } | undefined {
    if (Array.isArray(node)) return node.map((child) => buttonProps(child, text)).find(Boolean);
    if (!node || typeof node !== "object" || !("props" in node)) return undefined;
    const element = node as ReactElement<{ children?: unknown; onClick?: () => void }>;
    return element.type === "button" && element.props.children === text
      ? (element.props as { onClick: () => void })
      : buttonProps(element.props.children, text);
  }
  const statusLine = (html: string) => {
    const start = html.lastIndexOf("<div", html.indexOf('<p role="status">'));
    return html.slice(start, html.indexOf("</div>", start) + 6);
  };

  it("stays as an empty, visually hidden live region while nothing narrows the list", () => {
    const line = statusLine(renderPage(""));

    expect(line).toContain('<div class="sr-only"><p role="status"></p></div>');
  });

  it("shows how many entries search and filters leave, with Clear filters", () => {
    expect(statusLine(renderPage("platform"))).toContain("Showing 1 of 2");
    expect(statusLine(renderPage("platform"))).toContain(">Clear filters</button>");

    const page = mountPage();
    toolbar(page.render()).onNeedsAttentionOnlyChange!(true);
    expect(statusLine(renderToStaticMarkup(page.render()))).toContain("Showing 0 of 2");
  });

  it("counts the Archive view on its own", () => {
    const archived = { ...titleMatch, id: "archived", archivedAt: "2026-09-03T00:00:00.000Z" };

    expect(
      statusLine(renderPage("software", { applications: [archived, descriptionMatch], viewMode: "archive" })),
    ).toContain("Showing 1 of 1");
  });

  it("clears search and filters but keeps sort, columns, widths and the Active/Total choice", () => {
    const resetTablePreferences = vi.fn();
    const updateSettings = vi.fn();
    const sort = { column: "company", direction: "ascending" } as const;
    const page = mountPage({
      resetTablePreferences,
      tablePreferences: { ...tablePreferences, columnWidths: { company: 300 }, includeArchived: true, sort },
      updateSettings,
    });
    let tree = page.render();
    toolbar(tree).onSearchQueryChange!("platform");
    toolbar(tree).onFilterChange!({ statuses: ["Interviewing"] });
    toolbar(tree).onNeedsAttentionOnlyChange!(true);
    tree = page.render();

    buttonProps(tree, "Clear filters")!.onClick();
    tree = page.render();
    const after = toolbar(tree);

    expect(after.searchQuery).toBe("");
    expect(after.filters).toEqual(DEFAULT_APPLICATION_FILTERS);
    expect(after.needsAttentionOnly).toBe(false);
    expect(after.sort).toEqual(sort);
    expect(
      tree.props.children.find((child: ReactElement) => child?.type === ApplicationsTable).props
        .columnWidths.company,
    ).toBe(300);
    expect(renderToStaticMarkup(tree)).toContain("Total applications");
    expect(resetTablePreferences).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(statusLine(renderToStaticMarkup(tree))).toContain('class="sr-only"');
  });
});

describe("no-results empty state (#257)", () => {
  const emptyState = (html: string) => {
    const start = html.indexOf('<div class="flex min-h-[280px]');
    return start === -1 ? "" : html.slice(start, html.indexOf("</section>", start));
  };

  it("offers Clear filters when search or filters hide every entry", () => {
    const html = emptyState(renderPage("no such job"));

    expect(html).toContain("No matching applications");
    expect(html).toMatch(/<button class="inline-flex h-10[^"]*max-md:h-11" type="button">Clear filters<\/button>/);
  });

  it("leaves the first-run empty state without an action", () => {
    const html = emptyState(renderPage("", { applications: [] }));

    expect(html).toContain("No applications yet");
    expect(html).not.toContain("<button");
  });
});
