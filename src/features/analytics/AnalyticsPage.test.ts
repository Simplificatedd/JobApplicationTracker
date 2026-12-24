import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  Activity,
  Application,
  Interview,
} from "../../types/application";
import {
  deriveActivityCalendarDays,
  deriveApplicationPaths,
  deriveApplicationsOverTime,
  deriveInterviewsOverTime,
  deriveOutcomes,
  derivePipelineByStatus,
  isInDateRange,
} from "./AnalyticsPage";
import { fillPeriods } from "./TimeSeriesChart";

const interviews: Interview[] = [
  {
    id: "interview-1",
    applicationId: "app-1",
    dateTime: "2026-09-20T10:00",
    round: 1,
    type: "technical",
    mode: "video",
    proctored: false,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
  {
    id: "interview-2",
    applicationId: "app-1",
    dateTime: "2026-09-20T14:00",
    round: 2,
    type: "recruiter",
    mode: "phone",
    proctored: false,
    createdAt: "2026-09-02T00:00:00.000Z",
    updatedAt: "2026-09-02T00:00:00.000Z",
  },
];

describe("interview analytics", () => {
  it("counts interview records rather than applications", () => {
    expect(deriveInterviewsOverTime(interviews, "daily")).toEqual([
      { label: "2026-09-20", value: 2 },
    ]);
  });

  it("uses interview records in activity calendar summaries", () => {
    const day = deriveActivityCalendarDays([], [], interviews).find(
      (candidate) => candidate.date === "2026-09-20",
    );

    expect(day?.summary).toContain("2 interviews scheduled");
  });
});

const baseApplication: Application = {
  id: "app-base",
  company: "Example Company",
  jobTitle: "Engineer",
  jobDescription: "",
  status: "Awaiting Response",
  workMode: "unknown",
  jobType: "full-time",
  followUpNeeded: false,
  interviewProctored: false,
  priority: "medium",
  contactsCount: 0,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-05T00:00:00.000Z",
};

describe("activity calendar local dates", () => {
  afterEach(() => vi.useRealTimers());

  it.each([2, 9, 10])("keeps every day of local month %s, including DST boundaries", (month) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, month, 15, 12));
    const days = deriveActivityCalendarDays([], [], []);
    const prefix = `2026-${String(month + 1).padStart(2, "0")}`;
    const length = new Date(2026, month + 1, 0).getDate();
    expect(days.map(day => day.date)).toEqual(Array.from(
      { length }, (_, index) => `${prefix}-${String(index + 1).padStart(2, "0")}`,
    ));
  });

  it("buckets timestamps and date-only applications on the same local day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 12));
    const localMidnight = new Date(2026, 9, 1, 0, 15).toISOString();
    const days = deriveActivityCalendarDays([
      { ...baseApplication, dateApplied: "2026-10-01" },
      { ...baseApplication, id: "timestamp", dateApplied: undefined, createdAt: localMidnight },
    ], [], [{ ...interviews[0], dateTime: localMidnight }]);
    expect(days[0].date).toBe("2026-10-01");
    expect(days[0].summary).toContain("2 jobs applied");
    expect(days[0].summary).toContain("1 interview");
    expect(days[1].tone).toBe("none");
  });

  it("keeps late-night events and assessment dates on their local day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 12));
    const lateNight = new Date(2026, 8, 30, 23, 45).toISOString();
    const days = deriveActivityCalendarDays([], [{
      id: "event", applicationId: "app-1", type: "status_changed",
      message: "Changed", statusTo: "Interviewing", createdAt: lateNight,
    }], [], [{
      id: "assessment", applicationId: "app-1", number: 1,
      type: "coding", platform: "Other", progress: "not-started", result: "unknown",
      proctored: "unknown",
      receivedAt: lateNight, createdAt: lateNight, updatedAt: lateNight,
    }]);
    const day = days.find(day => day.date === "2026-09-30");
    expect(day?.summary).toContain("1 major status change");
    expect(day?.summary).toContain("1 assessment event");
    expect(days.find(day => day.date === "2026-10-01")?.tone).toBe("none");
  });

  it("doesn't draw every day since a mistyped year (#410)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 12));
    const days = deriveActivityCalendarDays([
      { ...baseApplication, dateApplied: "1026-12-03" },
      { ...baseApplication, id: "real", dateApplied: "2026-10-02" },
    ], [], [{ ...interviews[0], dateTime: "0202-01-01T10:00" }]);
    expect(days).toHaveLength(31);
    expect(days[1].summary).toContain("1 job applied");
  });

  it("ignores malformed dates instead of throwing or inventing activity", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 12));
    const days = deriveActivityCalendarDays([
      { ...baseApplication, dateApplied: "2026-02-30" },
    ], [{
      id: "invalid", applicationId: "app-1", type: "status_changed",
      message: "Invalid", createdAt: "not-a-date",
    }], [{ ...interviews[0], dateTime: "invalid" }]);
    expect(days[0].date).toBe("2026-10-01");
    expect(days.every(day => day.tone === "none")).toBe(true);
  });
});

describe("activity calendar event facts", () => {
  afterEach(() => vi.useRealTimers());

  function calendarDay(activities: Activity[], scheduled: Interview[] = []) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 12));
    return deriveActivityCalendarDays([], activities, scheduled).find(
      day => day.date === "2026-09-03",
    )!;
  }

  const event: Activity = {
    id: "event", applicationId: "app-1", type: "status_changed",
    message: "Misleading message: offer rejected", createdAt: "2026-09-03T12:00",
    statusFrom: "Interviewing", statusTo: "Offered",
  };

  it("uses structured statuses rather than contradictory message text", () => {
    expect(calendarDay([event]).summary)
      .toBe("On this date: 1 offer; 1 major status change.");
    expect(calendarDay([{ ...event, message: "Offer", statusTo: "Rejected" }]))
      .toMatchObject({ tone: "rejection", summary: "On this date: 1 rejection; 1 major status change." });
  });

  it("ignores arbitrary offer/rejection mentions and status fields on ordinary edits", () => {
    expect(calendarDay([{ ...event, type: "updated" }]).tone).toBe("none");
  });

  it("counts creation facts but not acceptance or repeated identical statuses as new offers", () => {
    const activities: Activity[] = [
      { ...event, type: "created", statusFrom: undefined },
      { ...event, id: "accepted", statusFrom: "Offered", statusTo: "Accepted" },
      { ...event, id: "unchanged", statusFrom: "Offered" },
    ];
    const before = structuredClone(activities);
    expect(calendarDay(activities).summary)
      .toBe("On this date: 1 offer; 2 major status changes.");
    expect(activities).toEqual(before);
  });

  it("reuses supported legacy status normalization without guessing offer dates", () => {
    expect(calendarDay([{
      ...event, statusFrom: undefined, statusTo: undefined,
      message: "Status changed to Rejected.",
    }]).tone).toBe("rejection");
    // Legacy message-only Offered means Accepted in the existing compatibility rules.
    expect(calendarDay([{
      ...event, statusFrom: undefined, statusTo: undefined,
      message: "Status changed to Offered.",
    }]).summary).toBe("On this date: 1 major status change.");
  });

  it("labels both past and future dated interviews scheduled and ignores undated records", () => {
    const scheduled: Interview[] = interviews.map(interview => ({
      ...interview, dateTime: "2026-09-03T10:00",
    }));
    scheduled.push({ ...interviews[0], id: "undated", dateTime: undefined });
    expect(calendarDay([], scheduled).summary).toBe("On this date: 2 interviews scheduled.");
    vi.setSystemTime(new Date(2026, 8, 1, 12));
    const future = deriveActivityCalendarDays([], [], scheduled).find(
      day => day.date === "2026-09-03",
    );
    expect(future?.summary).toBe("On this date: 2 interviews scheduled.");
  });
});

describe("outcome analytics", () => {
  const applications: Application[] = [
    { ...baseApplication, id: "accepted", status: "Accepted" },
    { ...baseApplication, id: "pending", status: "Offered" },
    { ...baseApplication, id: "offered-rejected", status: "Rejected" },
    { ...baseApplication, id: "interviewed-rejected", status: "Rejected" },
  ];
  const activities: Activity[] = [
    {
      id: "offered",
      applicationId: "offered-rejected",
      type: "status_changed",
      message: "Status changed to Offered.",
      statusFrom: "Awaiting Response",
      statusTo: "Offered",
      createdAt: "2026-09-03T00:00:00.000Z",
    },
  ];
  const outcomeInterviews: Interview[] = [
    {
      ...interviews[0],
      id: "outcome-interview",
      applicationId: "interviewed-rejected",
    },
  ];

  it("counts accepted and later-rejected applications as offers received", () => {
    expect(
      deriveOutcomes(applications, activities, outcomeInterviews),
    ).toEqual([
      { label: "Offers received", value: 3 },
      { label: "Accepted", value: 1 },
      { label: "Rejected", value: 2 },
    ]);
  });

  it("keeps pending offers and accepted applications separate in the pipeline", () => {
    const pipeline = derivePipelineByStatus(applications);

    expect(pipeline).toContainEqual({ label: "Offered", value: 1 });
    expect(pipeline).toContainEqual({ label: "Accepted", value: 1 });
    expect(pipeline).toContainEqual({ label: "Rejected", value: 2 });
  });

  it("reports distinct rejection paths", () => {
    expect(
      deriveApplicationPaths(applications, activities, outcomeInterviews),
    ).toEqual([
      { label: "Accepted", value: 1 },
      { label: "Offer pending", value: 1 },
      { label: "Offered → Rejected", value: 1 },
      { label: "Interviewed → Rejected", value: 1 },
    ]);
  });
});

describe.each(["UTC", "Asia/Singapore", "America/Los_Angeles"])("analytics date range in %s (#196)", zone => {
  afterEach(() => vi.unstubAllEnvs());

  it("includes a date-only value on the first day of the range", () => {
    vi.stubEnv("TZ", zone);
    const start = new Date(2026, 10, 5);
    expect(isInDateRange("2026-11-05", start)).toBe(true);
    expect(isInDateRange("2026-11-04", start)).toBe(false);
    expect(isInDateRange("2026-02-30", start)).toBe(false);
    expect(isInDateRange(undefined, start)).toBe(false);
    expect(isInDateRange(undefined, null)).toBe(true);
  });

  it("compares timestamps as instants", () => {
    vi.stubEnv("TZ", zone);
    const start = new Date(2026, 10, 5);
    expect(isInDateRange(new Date(2026, 10, 5, 0, 1).toISOString(), start)).toBe(true);
    expect(isInDateRange(new Date(2026, 10, 4, 23, 59).toISOString(), start)).toBe(false);
  });
});

describe.each(["UTC", "Asia/Singapore", "America/Los_Angeles"])("analytics time buckets in %s (#196)", zone => {
  afterEach(() => vi.unstubAllEnvs());
  const applied = (dateApplied: string) => ({ ...baseApplication, id: dateApplied, dateApplied });
  // 1 Nov 2026 is a Sunday and the day US daylight saving ends.
  const applications = ["2026-11-01", "2026-11-05", "2026-11-07", "2026-11-30", "2026-12-01"].map(applied);

  it("groups date-only values by their calendar day, Sunday week and month", () => {
    vi.stubEnv("TZ", zone);
    expect(deriveApplicationsOverTime(applications, "daily").map(({ label }) => label))
      .toEqual(["2026-11-01", "2026-11-05", "2026-11-07", "2026-11-30", "2026-12-01"]);
    expect(deriveApplicationsOverTime(applications, "weekly")).toEqual([
      { label: "2026-11-01 week", value: 3 },
      { label: "2026-11-29 week", value: 2 },
    ]);
    expect(deriveApplicationsOverTime(applications, "monthly")).toEqual([
      { label: "2026-11", value: 4 },
      { label: "2026-12", value: 1 },
    ]);
  });

  it("groups timestamps by the viewer's local day", () => {
    vi.stubEnv("TZ", zone);
    const early = [{ ...interviews[0], dateTime: "2026-11-05T03:00" }];
    expect(deriveInterviewsOverTime(early, "daily")).toEqual([{ label: "2026-11-05", value: 1 }]);
    expect(deriveInterviewsOverTime(early, "weekly")).toEqual([{ label: "2026-11-01 week", value: 1 }]);
    const instant = [{ ...interviews[0], dateTime: "2026-11-07T18:30:00.000Z" }];
    const localDay = { UTC: "2026-11-07", "Asia/Singapore": "2026-11-08", "America/Los_Angeles": "2026-11-07" }[zone];
    expect(deriveInterviewsOverTime(instant, "daily")).toEqual([{ label: localDay, value: 1 }]);
    expect(deriveInterviewsOverTime(instant, "weekly")).toEqual([
      { label: zone === "Asia/Singapore" ? "2026-11-08 week" : "2026-11-01 week", value: 1 },
    ]);
  });
});

describe("daily charts over a long range (#414)", () => {
  const points = (last: string) => fillPeriods([{ label: "2025-01-01", value: 1 }, { label: last, value: 2 }], "daily");

  it("keeps every empty day over 14 months", () => {
    const filled = points("2026-03-03");
    expect(filled).toHaveLength(427);
    expect(filled.filter((point) => point.value === 0)).toHaveLength(425);
  });

  it("still leaves an extreme range unfilled", () => {
    expect(points("2206-01-01")).toHaveLength(2);
  });
});
