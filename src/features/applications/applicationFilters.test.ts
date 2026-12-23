import { afterEach, describe, expect, it, vi } from "vitest";
import type { Application, Interview } from "../../types/application";
import { setDisplayTimeZone } from "../../lib/dateTime";
import { classifyReminderSeverity } from "../../lib/reminders";
import { normalizeSnapshot } from "../../storage/normalizeSnapshot";
import { snapshot } from "../../test/assessmentFixtures";
import {
  applyApplicationFilters,
  DEFAULT_APPLICATION_FILTERS,
  DEFAULT_SORT_STATE,
  getApplicationFilterOptions,
  includeSelectedFilterOption,
  countActiveFilters,
  getActiveFilterChips,
  normalizeApplicationFilters,
  normalizeApplicationSort,
  sortApplications,
} from "./applicationFilters";

const baseApplication: Application = {
  id: "app-base",
  company: "Example Company",
  jobTitle: "Software Engineer",
  jobDescription: "Build reliable software.",
  status: "Awaiting Response",
  workMode: "unknown",
  jobType: "internship",
  followUpNeeded: false,
  interviewProctored: false,
  deadlineEntryMode: "exact",
  priority: "medium",
  contactsCount: 0,
  createdAt: "2026-09-20T00:00:00.000Z",
  updatedAt: "2026-09-20T00:00:00.000Z",
};

describe("application company and location filters", () => {
  const applications: Application[] = [
    {
      ...baseApplication,
      id: "london",
      company: "  Acme   Labs ",
      location: "  London   Office ",
    },
    {
      ...baseApplication,
      id: "tokyo",
      company: "Example Company",
      location: "Tokyo",
    },
  ];

  it("filters arbitrary saved values with normalized casing and spacing", () => {
    expect(
      applyApplicationFilters(applications, {
        ...DEFAULT_APPLICATION_FILTERS,
        company: "acme labs",
        location: "london office",
      }),
    ).toEqual([applications[0]]);
  });

  it("composes company and location with other filters", () => {
    expect(
      applyApplicationFilters(applications, {
        ...DEFAULT_APPLICATION_FILTERS,
        company: "Example Company",
        location: "Tokyo",
        statuses: ["Awaiting Response"],
      }),
    ).toEqual([applications[1]]);
  });

  it("builds trimmed, deduplicated, sorted options from saved values", () => {
    const duplicates = [
      ...applications,
      {
        ...baseApplication,
        id: "duplicate",
        company: "acme labs",
        location: "london office",
      },
    ];

    expect(getApplicationFilterOptions(duplicates, "company")).toEqual([
      "Acme Labs",
      "Example Company",
    ]);
    expect(getApplicationFilterOptions(duplicates, "location")).toEqual([
      "London Office",
      "Tokyo",
    ]);
  });

  it("fills newly added filter fields in saved legacy preferences", () => {
    expect(
      normalizeApplicationFilters({ location: "Tokyo" }).company,
    ).toBe("");
  });

  it("reads a status filter saved before #319 as a one-item list and drops unknown statuses", () => {
    const legacy = (status: unknown) => normalizeApplicationFilters({ status } as never).statuses;
    expect(legacy("Offered")).toEqual(["Offered"]);
    expect(legacy("")).toEqual([]);
    expect(legacy(undefined)).toEqual([]);
    expect(normalizeApplicationFilters({ statuses: ["Offered", "Nope" as never, "Rejected"] }).statuses).toEqual(["Offered", "Rejected"]);
  });

  it("saves no \"status\" key, so older versions see no status filter (#319)", () => {
    const saved = normalizeApplicationFilters({ status: "Offered", statuses: [] } as never);

    // Older versions read only "status" (one status, "" for none) and would treat
    // any list there as a filter that matches nothing.
    expect("status" in saved).toBe(false);
    expect("status" in DEFAULT_APPLICATION_FILTERS).toBe(false);
    expect(saved.statuses).toEqual([]);
  });

  it("shows applications in any of the picked statuses (#319)", () => {
    const awaiting = { ...applications[0], status: "Awaiting Response" as const };
    const offered = { ...applications[0], id: "offered", status: "Offered" as const };
    const rejected = { ...applications[0], id: "rejected", status: "Rejected" as const };
    expect(applyApplicationFilters([awaiting, offered, rejected], { ...DEFAULT_APPLICATION_FILTERS, statuses: ["Offered", "Rejected"] }))
      .toEqual([offered, rejected]);
    expect(countActiveFilters({ ...DEFAULT_APPLICATION_FILTERS, statuses: [] }, false)).toBe(0);
    expect(countActiveFilters({ ...DEFAULT_APPLICATION_FILTERS, statuses: ["Offered", "Rejected"] }, false)).toBe(1);
  });

  it("builds one readable chip per active filter value, each removing only its own value (#320)", () => {
    const chips = getActiveFilterChips({
      ...DEFAULT_APPLICATION_FILTERS,
      company: "Acme",
      statuses: ["Offered", "Rejected"],
      updatedAt: "7_days",
      salary: "blank",
      interviewType: "technical-interview",
    });

    expect(chips.map((chip) => chip.label)).toEqual([
      "Company: Acme",
      "Last updated: Past 7 days",
      "Status: Offered",
      "Status: Rejected",
      "Stage type: Technical",
      "Salary / Pay: Blank",
    ]);
    expect(chips.find((chip) => chip.label === "Status: Offered")?.remove).toEqual({ statuses: ["Rejected"] });
    expect(chips.find((chip) => chip.label === "Company: Acme")?.remove).toEqual({ company: "" });
    expect(getActiveFilterChips(DEFAULT_APPLICATION_FILTERS)).toEqual([]);
  });

  it("normalizes a remembered legacy stage-type filter", () => {
    expect(
      normalizeApplicationFilters({ interviewType: "HackerRank" })
        .interviewType,
    ).toBe("HackerRank");
  });
});

describe("default application sorting", () => {
  it("shows the most recently updated applications first", () => {
    const olderApplication = {
      ...baseApplication,
      id: "older",
      updatedAt: "2026-09-20T00:00:00.000Z",
    };
    const newerApplication = {
      ...baseApplication,
      id: "newer",
      updatedAt: "2026-09-21T00:00:00.000Z",
    };

    expect(DEFAULT_SORT_STATE).toEqual({
      column: "updatedAt",
      direction: "descending",
    });
    expect(
      sortApplications([olderApplication, newerApplication], DEFAULT_SORT_STATE),
    ).toEqual([newerApplication, olderApplication]);
  });

  it("resets a removed deadline sort from saved preferences", () => {
    expect(
      normalizeApplicationSort({
        column: "deadline",
        direction: "ascending",
      }),
    ).toEqual(DEFAULT_SORT_STATE);
  });

  it("resets a saved Actions sort, which is no longer offered (#308)", () => {
    expect(
      normalizeApplicationSort({ column: "actions", direction: "descending" }),
    ).toEqual(DEFAULT_SORT_STATE);
  });

  it("sorts applications by offer deadline", () => {
    const laterOffer = {
      ...baseApplication,
      id: "later-offer",
      offerDeadline: "2026-10-05T17:00",
    };
    const earlierOffer = {
      ...baseApplication,
      id: "earlier-offer",
      offerDeadline: "2026-10-03T17:00",
    };

    expect(
      sortApplications([laterOffer, earlierOffer], {
        column: "offerDeadline",
        direction: "ascending",
      }),
    ).toEqual([earlierOffer, laterOffer]);
  });
});

describe("offer deadline filter", () => {
  const offered = {
    ...baseApplication,
    id: "offered",
    offerDeadline: "2026-10-03T17:00",
    status: "Offered" as const,
  };
  const noDeadline = { ...baseApplication, id: "no-deadline" };

  it("finds applications with an offer deadline", () => {
    expect(
      applyApplicationFilters([offered, noDeadline], {
        ...DEFAULT_APPLICATION_FILTERS,
        offerDeadline: "scheduled",
      }),
    ).toEqual([offered]);
  });

  it("finds applications without an offer deadline", () => {
    expect(
      applyApplicationFilters([offered, noDeadline], {
        ...DEFAULT_APPLICATION_FILTERS,
        offerDeadline: "blank",
      }),
    ).toEqual([noDeadline]);
  });
});

describe.each(["UTC", "Asia/Singapore", "America/Los_Angeles"])("date-only deadlines in %s (#196)", zone => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  function at(localTime: string) {
    vi.stubEnv("TZ", zone);
    vi.useFakeTimers();
    vi.setSystemTime(new Date(localTime));
  }

  const dueOn = (id: string, offerDeadline: string) => ({ ...baseApplication, id, offerDeadline });
  const filter = (applications: Application[], offerDeadline: "overdue" | "upcoming") =>
    applyApplicationFilters(applications, { ...DEFAULT_APPLICATION_FILTERS, offerDeadline }).map(({ id }) => id);

  it("treats a deadline on today's date as upcoming, not overdue", () => {
    at("2026-11-05T09:00");
    const applications = [dueOn("yesterday", "2026-11-04"), dueOn("today", "2026-11-05"),
      dueOn("in-7-days", "2026-11-12"), dueOn("in-8-days", "2026-11-13")];
    expect(filter(applications, "overdue")).toEqual(["yesterday"]);
    expect(filter(applications, "upcoming")).toEqual(["today", "in-7-days"]);
  });

  it("keeps calendar days across the daylight saving change", () => {
    at("2026-11-01T09:00");
    const applications = [dueOn("before", "2026-10-31"), dueOn("change-day", "2026-11-01"),
      dueOn("after", "2026-11-08")];
    expect(filter(applications, "overdue")).toEqual(["before"]);
    expect(filter(applications, "upcoming")).toEqual(["change-day", "after"]);
  });

  it("sorts date-only and timed deadlines by calendar day", () => {
    vi.stubEnv("TZ", zone);
    const dayOnly = dueOn("day-only", "2026-11-05");
    const evening = dueOn("evening-before", "2026-11-04T18:00");
    const morning = dueOn("next-morning", "2026-11-06T09:00");
    expect(sortApplications([morning, dayOnly, evening], { column: "offerDeadline", direction: "ascending" })
      .map(({ id }) => id)).toEqual(["evening-before", "day-only", "next-morning"]);
  });
});

describe("filters with a Settings time zone that differs from the device (#413)", () => {
  afterEach(() => {
    setDisplayTimeZone("");
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("uses the Settings day, like the reminders do", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    setDisplayTimeZone("America/Los_Angeles");
    vi.useFakeTimers();
    // 6:00 pm on 9 December in Los Angeles, already 10 December in Singapore.
    vi.setSystemTime(new Date("2026-12-09T18:00:00-08:00"));
    const ids = (applications: Application[], filters: Partial<typeof DEFAULT_APPLICATION_FILTERS>) =>
      applyApplicationFilters(applications, { ...DEFAULT_APPLICATION_FILTERS, ...filters }).map(({ id }) => id);

    const offers = ["2026-12-08T23:30:00-08:00", "2026-12-09T07:30:00-08:00", "2026-12-16T23:30:00-08:00", "2026-12-17T00:30:00-08:00"]
      .map((offerDeadline) => ({ ...baseApplication, id: offerDeadline.slice(5, 10), offerDeadline }));
    expect(ids(offers, { offerDeadline: "overdue" })).toEqual(["12-08"]);
    expect(ids(offers, { offerDeadline: "upcoming" })).toEqual(["12-09", "12-16"]);
    expect(offers.map(({ offerDeadline }) => classifyReminderSeverity(offerDeadline, 3)))
      .toEqual(["overdue", "due_today", "upcoming", "upcoming"]);

    const updated = ["2026-12-09T00:30:00-08:00", "2026-12-08T23:30:00-08:00", "2026-12-02T00:30:00-08:00", "2026-12-01T23:30:00-08:00",
      "2026-11-09T00:30:00-08:00", "2026-11-08T23:30:00-08:00"]
      .map((updatedAt) => ({ ...baseApplication, id: updatedAt.slice(5, 10), updatedAt }));
    expect(ids(updated, { updatedAt: "today" })).toEqual(["12-09"]);
    expect(ids(updated, { updatedAt: "7_days" })).toEqual(["12-09", "12-08", "12-02"]);
    expect(ids(updated, { updatedAt: "30_days" })).toEqual(["12-09", "12-08", "12-02", "12-01", "11-09"]);
  });
});

describe("follow-up auto-reset filter", () => {
  const disabled = {
    ...baseApplication,
    id: "auto-reset-off",
    followUpAutoResetEnabled: false,
    followUpPromptDays: 7,
  };
  const enabled = {
    ...baseApplication,
    id: "auto-reset-on",
    followUpAutoResetEnabled: true,
    followUpPromptDays: 7,
  };

  it("distinguishes disabled auto-reset from a stored prompt duration", () => {
    expect(
      applyApplicationFilters([disabled, enabled], {
        ...DEFAULT_APPLICATION_FILTERS,
        followUpPromptDays: "off",
      }),
    ).toEqual([disabled]);
    expect(
      applyApplicationFilters([disabled, enabled], {
        ...DEFAULT_APPLICATION_FILTERS,
        followUpPromptDays: "7",
      }),
    ).toEqual([enabled]);
  });
});

describe("cover letter filter", () => {
  it("treats stored cover letters and legacy version labels as assigned", () => {
    const stored = {
      ...baseApplication,
      id: "stored-cover-letter",
      coverLetterId: "cover-letter-1",
    };
    const legacy = {
      ...baseApplication,
      id: "legacy-cover-letter",
      coverLetterVersion: "Acme draft",
    };
    const unassigned = { ...baseApplication, id: "no-cover-letter" };

    expect(
      applyApplicationFilters([stored, legacy, unassigned], {
        ...DEFAULT_APPLICATION_FILTERS,
        coverLetterVersion: "filled",
      }),
    ).toEqual([stored, legacy]);
  });
});

describe("canonical interview filters", () => {
  const interviews: Interview[] = [
    {
      id: "interview-1",
      applicationId: baseApplication.id,
      dateTime: "2026-10-01T10:00",
      round: 1,
      type: "technical",
      mode: "video",
      proctored: false,
      createdAt: baseApplication.createdAt,
      updatedAt: baseApplication.updatedAt,
    },
    {
      id: "interview-2",
      applicationId: baseApplication.id,
      round: 2,
      type: "recruiter",
      mode: "phone",
      proctored: false,
      createdAt: baseApplication.createdAt,
      updatedAt: baseApplication.updatedAt,
    },
  ];

  it("matches type and round against any interview record", () => {
    expect(
      applyApplicationFilters(
        [baseApplication],
        {
          ...DEFAULT_APPLICATION_FILTERS,
          interviewRound: "2",
          interviewType: "technical-interview",
        },
        interviews,
      ),
    ).toEqual([baseApplication]);
  });

  it("uses all interview records for scheduled presence", () => {
    expect(
      applyApplicationFilters(
        [baseApplication],
        { ...DEFAULT_APPLICATION_FILTERS, interview: "scheduled" },
        interviews,
      ),
    ).toEqual([baseApplication]);
  });

  it.each([
    ["technical", "technical-interview"],
    ["recruiter", "recruiter-screen"],
    ["face-to-face", "other"],
  ] as const)("finds preserved %s records under %s", (legacy, canonical) => {
    const stored = { ...interviews[0], type: legacy };
    const normalized = normalizeSnapshot(snapshot({
      applications: [baseApplication], interviews: [stored],
    }));
    const before = structuredClone(normalized);
    const filters = { ...DEFAULT_APPLICATION_FILTERS, interviewType: canonical };

    expect(normalized.interviews[0].type).toBe(legacy);
    expect(applyApplicationFilters(
      normalized.applications, filters, normalized.interviews,
    )).toEqual(normalized.applications);
    expect(applyApplicationFilters(
      [{ ...baseApplication, interviewType: legacy }], filters,
    )).toHaveLength(1);
    expect(normalized).toEqual(before);
  });

  it("keeps canonical matching scoped to the application's interviews", () => {
    const canonical = { ...interviews[0], type: "technical-interview" as const };
    const other = { ...baseApplication, id: "other-application" };
    const filters = {
      ...DEFAULT_APPLICATION_FILTERS, interviewType: "technical-interview" as const,
    };
    expect(applyApplicationFilters([baseApplication, other], filters, [canonical]))
      .toEqual([baseApplication]);
    expect(applyApplicationFilters([baseApplication], filters, [interviews[1]]))
      .toEqual([]);
    expect(applyApplicationFilters([baseApplication], filters)).toEqual([]);
  });

  it("does not fall back to a projection when an empty interview list is supplied", () => {
    const projected = { ...baseApplication, interviewType: "technical" as const };
    const filters = {
      ...DEFAULT_APPLICATION_FILTERS, interviewType: "technical-interview" as const,
    };
    expect(applyApplicationFilters([projected], filters)).toEqual([projected]);
    expect(applyApplicationFilters([projected], filters, [])).toEqual([]);
  });

  it.each(["HireVue", "HackerRank", "online-assessment"] as const)(
    "does not reclassify %s as a canonical interview type", (type) => {
      expect(applyApplicationFilters([baseApplication], {
        ...DEFAULT_APPLICATION_FILTERS, interviewType: "technical-interview",
      }, [{ ...interviews[0], type }])).toEqual([]);
    },
  );
});

describe("includeSelectedFilterOption", () => {
  it("adds a selected value missing from the options", () => {
    expect(includeSelectedFilterOption(["Acme"], "Google")).toEqual([
      "Acme",
      "Google",
    ]);
  });

  it("leaves options unchanged when nothing new is selected", () => {
    const options = ["Acme"];

    expect(includeSelectedFilterOption(options, "Acme")).toBe(options);
    expect(includeSelectedFilterOption(options, "")).toBe(options);
  });
});
