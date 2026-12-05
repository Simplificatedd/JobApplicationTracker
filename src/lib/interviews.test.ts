import { afterEach, describe, expect, it, vi } from "vitest";
import type { Application, Interview } from "../types/application";
import {
  buildInterviewRecord,
  calculateDeadlineFromDuration,
  calculateInterviewDeadline,
  createInterviewRecord,
  getNextInterviewRound,
  isAssessmentStage,
  isValidInterviewRound,
  normalizeInterviewClassification,
  normalizeInterviewType,
  reconcileCanonicalInterviews,
  selectCurrentInterview,
  shouldShowProctored,
  updateInterviewRecord,
  upsertInterviewHistory,
} from "./interviews";

const application: Application = {
  id: "app-1",
  company: "Example Company",
  jobTitle: "Software Engineer",
  jobDescription: "",
  status: "Interviewing",
  workMode: "unknown",
  jobType: "internship",
  followUpNeeded: false,
  interviewRound: 1,
  interviewType: "technical-interview",
  interviewMode: "video",
  interviewProctored: false,
  deadlineEntryMode: "exact",
  priority: "medium",
  contactsCount: 0,
  createdAt: "2026-09-20T00:00:00.000Z",
  updatedAt: "2026-09-20T00:00:00.000Z",
};

const firstRound: Interview = {
  id: "interview-1",
  applicationId: application.id,
  round: 1,
  type: "technical-interview",
  mode: "video",
  proctored: false,
  notes: "Strong first round",
  createdAt: "2026-09-20T00:00:00.000Z",
  updatedAt: "2026-09-20T00:00:00.000Z",
};

describe("buildInterviewRecord", () => {
  it("updates the matching round without losing interview-only notes", () => {
    expect(
      buildInterviewRecord(
        { ...application, interviewDateTime: "2026-09-22T10:00" },
        [firstRound],
        "2026-09-21T00:00:00.000Z",
      ),
    ).toMatchObject({
      id: firstRound.id,
      dateTime: "2026-09-22T10:00",
      notes: firstRound.notes,
      round: 1,
    });
  });

  it("creates a distinct record for a new interview round", () => {
    const nextRound = buildInterviewRecord(
      { ...application, interviewRound: 2 },
      [firstRound],
      "2026-09-21T00:00:00.000Z",
    );

    expect(nextRound).toMatchObject({ applicationId: application.id, round: 2 });
    expect(nextRound?.id).not.toBe(firstRound.id);
    expect(upsertInterviewHistory([firstRound], nextRound!)).toHaveLength(2);
  });

  it("updates the projected record by ID when round numbers are duplicated", () => {
    const duplicateRound = {
      ...firstRound,
      id: "interview-duplicate",
      updatedAt: "2026-09-21T00:00:00.000Z",
    };

    expect(
      buildInterviewRecord(
        { ...application, interviewDateTime: "2026-09-22T10:00" },
        [firstRound, duplicateRound],
        "2026-09-22T00:00:00.000Z",
        firstRound.id,
      ),
    ).toMatchObject({
      dateTime: "2026-09-22T10:00",
      id: firstRound.id,
    });
  });

  it("supports an unscheduled interview record", () => {
    expect(
      buildInterviewRecord(
        { ...application, interviewDateTime: undefined },
        [],
        "2026-09-21T00:00:00.000Z",
      ),
    ).toMatchObject({ applicationId: application.id, dateTime: undefined });
  });

  it("does not infer a received time for a new exact deadline", () => {
    expect(
      buildInterviewRecord(
        {
          ...application,
          interviewDeadline: "2026-09-23T17:00",
          interviewDeadlineEntryMode: "exact",
          interviewDeadlineReceivedAt: undefined,
        },
        [],
        "2026-09-21T00:00:00.000Z",
      ),
    ).toMatchObject({
      deadline: "2026-09-23T17:00",
      deadlineEntryMode: "exact",
      deadlineReceivedAt: undefined,
    });
  });

  it("retains the creation-time fallback for a legacy relative deadline", () => {
    expect(
      buildInterviewRecord(
        {
          ...application,
          interviewDeadlineEntryMode: "2_days",
          interviewDeadlineReceivedAt: undefined,
        },
        [],
        "2026-09-21T00:00:00.000Z",
      ),
    ).toMatchObject({
      deadlineEntryMode: "2_days",
      deadlineReceivedAt: application.createdAt,
    });
  });

  it("uses interview-specific deadline timing metadata", () => {
    expect(
      buildInterviewRecord(
        {
          ...application,
          deadlineEntryMode: "1_day",
          interviewDeadlineEntryMode: "3_days",
          interviewDeadlineReceivedAt: "2026-09-21T08:00:00.000Z",
        },
        [],
        "2026-09-21T09:00:00.000Z",
      ),
    ).toMatchObject({
      deadlineEntryMode: "3_days",
      deadlineReceivedAt: "2026-09-21T08:00:00.000Z",
    });
  });

  it("does not rewrite history after the application leaves interviewing", () => {
    expect(
      buildInterviewRecord(
        { ...application, status: "Offered" },
        [firstRound],
        "2026-09-21T00:00:00.000Z",
      ),
    ).toBeUndefined();
  });

  it.each(["unknown", "other"] as const)(
    "preserves the canonical %s stage type with an asynchronous format",
    (type) => {
      expect(
        buildInterviewRecord(
          {
            ...application,
            interviewMode: "take-home",
            interviewType: type,
          },
          [],
          "2026-09-21T00:00:00.000Z",
        ),
      ).toMatchObject({ mode: "take-home", type });
    },
  );
});

describe("reconcileCanonicalInterviews", () => {
  it("does not create an empty record from interviewing status alone", () => {
    const statusOnlyApplication: Application = {
      ...application,
      interviewRound: undefined,
      interviewType: undefined,
      interviewMode: undefined,
      interviewProctored: false,
    };

    const result = reconcileCanonicalInterviews([statusOnlyApplication], []);

    expect(result.interviewWrites).toEqual([]);
    expect(result.interviews).toEqual([]);
  });

  it("migrates legacy application-only interview details into history", () => {
    const legacyApplication = {
      ...application,
      status: "Offered" as const,
      interviewDateTime: "2026-09-22T10:00",
      interviewLocation: "Career centre",
    };
    const result = reconcileCanonicalInterviews([legacyApplication], []);

    expect(result.interviewWrites).toHaveLength(1);
    expect(result.interviews[0]).toMatchObject({
      applicationId: application.id,
      dateTime: "2026-09-22T10:00",
      deadlineReceivedAt: undefined,
      location: "Career centre",
      round: 1,
    });
  });

  it("does not infer a received time while migrating an exact deadline", () => {
    const exactDeadlineApplication = {
      ...application,
      deadlineEntryMode: "exact" as const,
      interviewDateTime: "2026-09-22T10:00",
      interviewDeadline: "2026-09-23T17:00",
    };
    const result = reconcileCanonicalInterviews(
      [exactDeadlineApplication],
      [],
    );

    expect(result.interviews[0]).toMatchObject({
      deadline: "2026-09-23T17:00",
      deadlineEntryMode: "exact",
      deadlineReceivedAt: undefined,
    });
    expect(result.applications[0].interviewDeadlineReceivedAt).toBeUndefined();
  });

  it("moves an unambiguous legacy application deadline to a new interview", () => {
    const legacyApplication = {
      ...application,
      deadline: "2026-09-23T17:00",
      deadlineEntryMode: "2_days" as const,
      interviewDateTime: "2026-09-22T10:00",
    };
    const result = reconcileCanonicalInterviews([legacyApplication], []);

    expect(result.interviews[0]).toMatchObject({
      deadline: "2026-09-23T17:00",
      deadlineEntryMode: "2_days",
      deadlineReceivedAt: application.createdAt,
    });
    expect(result.applications[0]).toMatchObject({
      interviewDeadline: "2026-09-23T17:00",
      interviewDeadlineEntryMode: "2_days",
    });
  });

  it("moves a legacy deadline to the sole canonical interview", () => {
    const legacyApplication = {
      ...application,
      deadline: "2026-09-23T17:00",
      interviewRound: undefined,
      interviewType: undefined,
      interviewMode: undefined,
    };
    const result = reconcileCanonicalInterviews(
      [legacyApplication],
      [firstRound],
    );

    expect(result.interviewWrites).toEqual([
      expect.objectContaining({
        id: firstRound.id,
        deadline: "2026-09-23T17:00",
      }),
    ]);
    expect(result.applications[0].interviewDeadline).toBe(
      "2026-09-23T17:00",
    );
  });

  it("does not treat a generic deadline as interview evidence", () => {
    const deadlineOnlyApplication = {
      ...application,
      deadline: "2026-09-23T17:00",
      interviewRound: undefined,
      interviewType: undefined,
      interviewMode: undefined,
    };
    const result = reconcileCanonicalInterviews([deadlineOnlyApplication], []);

    expect(result.interviewWrites).toEqual([]);
    expect(result.interviews).toEqual([]);
    expect(result.applications).toEqual([deadlineOnlyApplication]);
  });

  it("does not guess which interview owns an ambiguous legacy deadline", () => {
    const secondRound: Interview = {
      ...firstRound,
      id: "interview-2",
      round: 2,
    };
    const legacyApplication = {
      ...application,
      deadline: "2026-09-23T17:00",
      interviewRound: undefined,
      interviewType: undefined,
      interviewMode: undefined,
    };
    const result = reconcileCanonicalInterviews(
      [legacyApplication],
      [firstRound, secondRound],
    );

    expect(result.interviewWrites).toEqual([]);
    expect(result.interviews.every((interview) => !interview.deadline)).toBe(true);
  });

  it("projects interview deadline timing metadata back to the application", () => {
    const timedInterview: Interview = {
      ...firstRound,
      deadlineEntryMode: "2_days",
      deadlineReceivedAt: "2026-09-21T08:00:00.000Z",
    };
    const result = reconcileCanonicalInterviews([application], [timedInterview]);

    expect(result.applications[0]).toMatchObject({
      interviewDeadlineEntryMode: "2_days",
      interviewDeadlineReceivedAt: "2026-09-21T08:00:00.000Z",
    });
  });

  it("projects the latest canonical round when no current round is stored", () => {
    const secondRound: Interview = {
      ...firstRound,
      id: "interview-2",
      round: 2,
      type: "hiring-manager-interview",
      mode: "onsite",
      location: "Main office",
      updatedAt: "2026-09-21T00:00:00.000Z",
    };
    const staleApplication = {
      ...application,
      status: "Offered" as const,
      interviewRound: undefined,
      interviewType: undefined,
      interviewMode: undefined,
    };
    const result = reconcileCanonicalInterviews(
      [staleApplication],
      [firstRound, secondRound],
    );

    expect(result.applications[0]).toMatchObject({
      interviewLocation: "Main office",
      interviewMode: "onsite",
      interviewRound: 2,
      interviewType: "hiring-manager-interview",
      updatedAt: staleApplication.updatedAt,
    });
    expect(result.applicationWrites).toEqual([result.applications[0]]);
    expect(result.interviews).toHaveLength(2);
  });

  it("projects the nearest upcoming interview instead of a stale round", () => {
    const secondRound: Interview = {
      ...firstRound,
      id: "interview-2",
      dateTime: "2026-09-24T10:00",
      round: 2,
      type: "hiring-manager-interview",
      mode: "onsite",
      updatedAt: "2026-09-21T00:00:00.000Z",
    };
    const earlierRound = {
      ...firstRound,
      dateTime: "2026-09-22T10:00",
    };
    const result = reconcileCanonicalInterviews(
      [application],
      [earlierRound, secondRound],
      new Date("2026-09-23T00:00:00.000Z"),
    );

    expect(result.applications[0]).toMatchObject({
      interviewMode: secondRound.mode,
      interviewRound: 2,
      interviewType: secondRound.type,
    });
    expect(result.applicationWrites).toEqual([result.applications[0]]);
  });

  it("preserves a newer application-only round when older history exists", () => {
    const secondRoundApplication = {
      ...application,
      interviewDateTime: "2026-09-24T14:00",
      interviewLocation: "Main office",
      interviewRound: 2,
      updatedAt: "2026-09-22T00:00:00.000Z",
    };
    const result = reconcileCanonicalInterviews(
      [secondRoundApplication],
      [firstRound],
    );

    expect(result.interviews).toHaveLength(2);
    expect(result.interviewWrites).toEqual([
      expect.objectContaining({
        dateTime: "2026-09-24T14:00",
        location: "Main office",
        round: 2,
      }),
    ]);
    expect(result.applications[0]).toMatchObject({
      interviewDateTime: "2026-09-24T14:00",
      interviewRound: 2,
    });
  });

  it("keeps a canonical interview authoritative after an unrelated application update", () => {
    const newerApplication = {
      ...application,
      interviewDateTime: "2026-09-24T14:00",
      interviewPlatform: "Teams",
      updatedAt: "2026-09-22T00:00:00.000Z",
    };
    const result = reconcileCanonicalInterviews(
      [newerApplication],
      [firstRound],
    );

    expect(result.interviewWrites).toEqual([]);
    expect(result.interviews).toEqual([firstRound]);
    expect(result.applications[0]).toMatchObject({
      interviewDateTime: firstRound.dateTime,
      interviewPlatform: firstRound.platform,
      interviewRound: firstRound.round,
      updatedAt: newerApplication.updatedAt,
    });
    expect(result.applicationWrites).toEqual([result.applications[0]]);
  });
});

describe("selectCurrentInterview", () => {
  it("prefers the nearest upcoming interview", () => {
    const laterRound = {
      ...firstRound,
      id: "interview-2",
      dateTime: "2026-10-05T10:00",
      round: 2,
    };
    const nextRound = {
      ...firstRound,
      dateTime: "2026-10-02T10:00",
    };

    expect(
      selectCurrentInterview(
        [laterRound, nextRound],
        new Date("2026-10-01T00:00:00.000Z"),
      ),
    ).toBe(nextRound);
  });

  it("falls back to the most recent past interview", () => {
    const olderRound = {
      ...firstRound,
      id: "interview-2",
      dateTime: "2026-09-20T10:00",
      round: 2,
    };
    const recentRound = {
      ...firstRound,
      dateTime: "2026-09-25T10:00",
    };

    expect(
      selectCurrentInterview(
        [olderRound, recentRound],
        new Date("2026-10-01T00:00:00.000Z"),
      ),
    ).toBe(recentRound);
  });

  it("uses the nearest upcoming deadline for an assessment", () => {
    const assessment = {
      ...firstRound,
      deadline: "2026-10-02T12:00",
      id: "assessment-1",
      round: 2,
    };

    expect(
      selectCurrentInterview(
        [firstRound, assessment],
        new Date("2026-10-01T00:00:00.000Z"),
      ),
    ).toBe(assessment);
  });

  it("uses a calculated relative deadline when no deadline is stored", () => {
    const assessment = {
      ...firstRound,
      deadlineEntryMode: "2_days" as const,
      deadlineReceivedAt: "2026-09-30T12:00:00.000Z",
      id: "assessment-1",
      round: 2,
    };

    expect(
      selectCurrentInterview(
        [firstRound, assessment],
        new Date("2026-10-01T00:00:00.000Z"),
      ),
    ).toBe(assessment);
  });
});

describe("interview record mutations", () => {
  it("creates distinct IDs even when round numbers are blank or duplicated", () => {
    const input = {
      applicationId: application.id,
      type: "technical" as const,
      mode: "video" as const,
      proctored: false,
    };
    const first = createInterviewRecord(input, application.createdAt);
    const second = createInterviewRecord(input, application.updatedAt);

    expect(first.id).not.toBe(second.id);
    expect(first.deadlineEntryMode).toBe("exact");
    expect(upsertInterviewHistory([first], second)).toHaveLength(2);
  });

  it("updates by record identity without changing ownership or creation time", () => {
    expect(
      updateInterviewRecord(
        firstRound,
        { round: 3, type: "recruiter" },
        "2026-09-22T00:00:00.000Z",
      ),
    ).toMatchObject({
      applicationId: firstRound.applicationId,
      createdAt: firstRound.createdAt,
      id: firstRound.id,
      round: 3,
      type: "recruiter",
      updatedAt: "2026-09-22T00:00:00.000Z",
    });
  });

  it("suggests the round after the highest numbered interview", () => {
    expect(getNextInterviewRound([firstRound, { ...firstRound, round: 4 }])).toBe(5);
    expect(getNextInterviewRound([])).toBe(1);
  });

  it("only accepts blank or positive whole-number rounds", () => {
    expect(isValidInterviewRound(undefined)).toBe(true);
    expect(isValidInterviewRound(1)).toBe(true);
    expect(isValidInterviewRound(0)).toBe(false);
    expect(isValidInterviewRound(-1)).toBe(false);
    expect(isValidInterviewRound(1.5)).toBe(false);
  });

  it.each(["unknown", "other"] as const)(
    "preserves the canonical %s stage type when adding an asynchronous stage",
    (type) => {
      expect(
        createInterviewRecord(
          {
            applicationId: application.id,
            mode: "take-home",
            proctored: false,
            type,
          },
          application.createdAt,
        ),
      ).toMatchObject({ mode: "take-home", type });
    },
  );
});

describe("normalizeInterviewClassification", () => {
  it.each([
    ["technical", "technical-interview"],
    ["recruiter", "recruiter-screen"],
    ["face-to-face", "other"],
    ["HireVue", "HireVue"],
    ["HackerRank", "HackerRank"],
  ] as const)("normalizes the legacy %s filter value", (type, expected) => {
    expect(normalizeInterviewType(type)).toBe(expected);
  });

  it.each([
    ["technical", "technical-interview"],
    ["recruiter", "recruiter-screen"],
  ] as const)("maps the legacy %s stage", (type, expected) => {
    expect(
      normalizeInterviewClassification({
        mode: "video",
        type,
      }),
    ).toMatchObject({ mode: "video", type: expected });
  });

  it("retains a legacy provider classification while populating the provider field", () => {
    expect(
      normalizeInterviewClassification({
        mode: "unknown",
        type: "HackerRank",
      }),
    ).toEqual({
      mode: "unknown",
      platform: "HackerRank",
      type: "HackerRank",
    });
  });

  it("preserves an explicit provider while normalizing its legacy type", () => {
    expect(
      normalizeInterviewClassification({
        mode: "unknown",
        platform: "ModernHire",
        type: "HireVue",
      }),
    ).toEqual({
      mode: "unknown",
      platform: "ModernHire",
      type: "HireVue",
    });
  });

  it("moves legacy face-to-face semantics into the format", () => {
    expect(
      normalizeInterviewClassification({
        mode: "unknown",
        type: "face-to-face",
      }),
    ).toEqual({ mode: "onsite", platform: undefined, type: "other" });
  });

  it.each(["unknown", "other"] as const)(
    "does not infer a stage type from an asynchronous format for %s",
    (type) => {
      expect(
        normalizeInterviewClassification({
          mode: "take-home",
          type,
        }),
      ).toEqual({
        mode: "take-home",
        platform: undefined,
        type,
      });
    },
  );

  it.each(["unknown", "other"] as const)(
    "does not rewrite a canonical %s stage during reconciliation",
    (type) => {
      const canonicalStage = {
        ...firstRound,
        mode: "take-home" as const,
        type,
      };
      const result = reconcileCanonicalInterviews(
        [{ ...application, interviewMode: "take-home", interviewType: type }],
        [canonicalStage],
      );

      expect(result.interviewWrites).toEqual([]);
      expect(result.interviews[0]).toBe(canonicalStage);
      expect(result.applications[0].interviewType).toBe(type);
    },
  );

  it("persists normalized legacy interview data during reconciliation", () => {
    const result = reconcileCanonicalInterviews(
      [application],
      [{ ...firstRound, platform: undefined, type: "HackerRank" }],
    );

    expect(result.interviews[0]).toMatchObject({
      platform: "HackerRank",
      type: "HackerRank",
    });
    expect(result.interviewWrites).toEqual([result.interviews[0]]);
    expect(result.applications[0]).toMatchObject({
      interviewPlatform: "HackerRank",
      interviewType: "HackerRank",
    });
  });
});

describe("calculateInterviewDeadline", () => {
  it.each([
    ["1_day", "2026-10-02T08:00:00.000Z"],
    ["2_days", "2026-10-03T08:00:00.000Z"],
    ["3_days", "2026-10-04T08:00:00.000Z"],
    ["72_hours", "2026-10-04T08:00:00.000Z"],
  ] as const)("calculates a %s deadline from its received time", (mode, expected) => {
    expect(
      calculateInterviewDeadline({
        ...firstRound,
        deadlineEntryMode: mode,
        deadlineReceivedAt: "2026-10-01T08:00:00.000Z",
      }),
    ).toBe(expected);
  });

  it("preserves an editable stored deadline", () => {
    expect(
      calculateInterviewDeadline({
        ...firstRound,
        deadline: "2026-10-05T17:30",
        deadlineEntryMode: "2_days",
        deadlineReceivedAt: "2026-10-01T08:00:00.000Z",
      }),
    ).toBe("2026-10-05T17:30");
  });

  it("does not invent an exact deadline", () => {
    expect(
      calculateInterviewDeadline({
        ...firstRound,
        deadline: undefined,
        deadlineEntryMode: "exact",
      }),
    ).toBeUndefined();
  });
});

describe("isAssessmentStage", () => {
  it.each([
    "take-home-assignment",
    "online-assessment",
  ] as const)("recognizes %s as an assessment", (type) => {
    expect(isAssessmentStage(type)).toBe(true);
  });

  it.each(["HireVue", "HackerRank"] as const)("does not infer assessment eligibility from %s", (type) => {
    expect(isAssessmentStage(type)).toBe(false);
  });

  it("does not classify a live interview as an assessment", () => {
    expect(isAssessmentStage("technical-interview")).toBe(false);
  });

  it("keeps a stored proctored value visible for a live stage", () => {
    expect(shouldShowProctored("technical-interview", true)).toBe(true);
  });

  it("hides an empty proctored value for a live stage", () => {
    expect(shouldShowProctored("technical-interview", false)).toBe(false);
  });
});

describe("calculateDeadlineFromDuration", () => {
  it("adds a custom number of hours", () => {
    expect(
      calculateDeadlineFromDuration(
        "2026-10-01T08:00:00.000Z",
        36,
        "hours",
      ),
    ).toBe("2026-10-02T20:00:00.000Z");
  });

  it("treats custom days as 24-hour periods", () => {
    expect(
      calculateDeadlineFromDuration(
        "2026-10-01T08:00:00.000Z",
        5,
        "days",
      ),
    ).toBe("2026-10-06T08:00:00.000Z");
  });

  it.each([
    ["", 24],
    ["not-a-date", 24],
    ["2026-10-01T08:00:00.000Z", 0],
    ["2026-10-01T08:00:00.000Z", -1],
    ["2026-10-01T08:00:00.000Z", Number.NaN],
  ])("rejects invalid duration input", (receivedAt, amount) => {
    expect(
      calculateDeadlineFromDuration(receivedAt, amount, "hours"),
    ).toBeUndefined();
  });

  it("rejects a finite duration that exceeds the supported range", () => {
    expect(
      calculateDeadlineFromDuration(
        "2026-10-01T08:00:00.000Z",
        Number.MAX_VALUE,
        "hours",
      ),
    ).toBeUndefined();
  });

  it("rejects a result outside JavaScript's valid date range", () => {
    expect(
      calculateDeadlineFromDuration(
        "+275760-09-12T00:00:00.000Z",
        48,
        "hours",
      ),
    ).toBeUndefined();
  });
});

describe("updateInterviewRecord time zones (#401)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keeps a time's saved zone when the form sends it back unchanged, and takes a changed time as typed", () => {
    vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
    const saved = { ...firstRound, dateTime: "2026-12-10T14:00+08:00" };
    // The form shows 13:00 in Vietnam and sends it back with the edited notes.
    expect(updateInterviewRecord(saved, { dateTime: "2026-12-10T13:00", notes: "Bring ID" }, "2026-12-01T00:00:00.000Z"))
      .toMatchObject({ dateTime: "2026-12-10T14:00+08:00", notes: "Bring ID" });
    expect(updateInterviewRecord(saved, { dateTime: "2026-12-10T15:00" }, "2026-12-01T00:00:00.000Z").dateTime)
      .toBe("2026-12-10T15:00");
  });
});
