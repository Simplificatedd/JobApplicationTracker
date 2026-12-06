import { afterEach, describe, expect, it, vi } from "vitest";
import type { Application, Interview } from "../types/application";
import { setDisplayTimeZone } from "./dateTime";
import { DEFAULT_USER_SETTINGS } from "./domain";
import {
  calculateFollowUpDueDate,
  classifyReminderSeverity,
  deriveApplicationNotifications,
  keepDismissedIdsForExistingJobs,
  selectUpcomingEvent,
  sortNotifications,
  type ReminderNotification,
} from "./reminders";

const baseApplication: Application = {
  id: "app-reminder",
  company: "Example Company",
  jobTitle: "Software Engineer",
  jobDescription: "",
  status: "Awaiting Response",
  workMode: "unknown",
  jobType: "internship",
  dateApplied: "2026-09-01",
  followUpNeeded: true,
  interviewProctored: false,
  deadlineEntryMode: "exact",
  priority: "medium",
  contactsCount: 0,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
};

describe("calculateFollowUpDueDate", () => {
  it("uses an explicit follow-up date before the configured default", () => {
    expect(
      calculateFollowUpDueDate(
        { ...baseApplication, followUpDate: "2026-09-12" },
      ),
    ).toBe("2026-09-12");
  });

  it("does not invent a due date when the stored date is blank", () => {
    expect(calculateFollowUpDueDate(baseApplication)).toBeUndefined();
  });
});

describe("classifyReminderSeverity", () => {
  // Local noon, so 20 September is "today" in every time zone.
  const now = new Date(2026, 8, 20, 12);

  it("classifies overdue, current, and upcoming dates", () => {
    expect(classifyReminderSeverity("2026-09-19", 3, now)).toBe("overdue");
    expect(classifyReminderSeverity("2026-09-20", 3, now)).toBe("due_today");
    expect(classifyReminderSeverity("2026-09-22", 3, now)).toBe("due_soon");
    expect(classifyReminderSeverity("2026-09-30", 3, now)).toBe("upcoming");
  });

  it("keeps timestamp reminders tied to their exact instant", () => {
    expect(
      classifyReminderSeverity(
        "2026-09-21T00:30:00.000Z",
        3,
        new Date("2026-09-21T00:00:00.000Z"),
      ),
    ).toBe("due_today");
  });

  it("treats invalid date stamps as upcoming instead of rolling them over", () => {
    expect(classifyReminderSeverity("2026-02-31", 3, now)).toBe("upcoming");
  });

  it("counts days in the Settings time zone, not this device's (#401)", () => {
    vi.stubEnv("TZ", "Europe/London");
    setDisplayTimeZone("Asia/Singapore");
    try {
      // 10:00 on 9 Dec in London is 18:00 in Singapore; 01:00 on 10 Dec in
      // Singapore is tomorrow there, as the app shows it.
      const londonMorning = new Date("2026-12-09T10:00:00Z");
      expect(classifyReminderSeverity("2026-12-10T01:00+08:00", 0, londonMorning)).toBe("upcoming");
      expect(classifyReminderSeverity("2026-12-09T23:00+08:00", 0, londonMorning)).toBe("due_today");
      expect(classifyReminderSeverity("2026-12-09", 0, londonMorning)).toBe("due_today");
      // A follow-up set for today at 20:00 in London (10 Dec in Singapore)
      // takes London's date, and is due today, not overdue.
      expect(classifyReminderSeverity("2026-12-09", 0, new Date("2026-12-09T20:00:00Z"))).toBe("due_today");
    } finally {
      setDisplayTimeZone("");
      vi.unstubAllEnvs();
    }
  });
});

describe("deriveApplicationNotifications", () => {
  it.each(["Accepted", "Rejected", "Withdrawn"] as const)(
    "excludes the final %s status",
    (status) => {
      const notifications = deriveApplicationNotifications(
        { ...baseApplication, status },
        DEFAULT_USER_SETTINGS,
        new Date("2026-09-20T12:00:00.000Z"),
      );

      expect(notifications).toEqual([]);
    },
  );

  it("reminds about a follow-up date set on an Offered application (#343)", () => {
    const notifications = deriveApplicationNotifications(
      { ...baseApplication, followUpDate: "2026-09-21", status: "Offered" },
      { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
      new Date("2026-09-20T12:00"),
    );

    expect(notifications).toEqual([
      expect.objectContaining({ severity: "due_soon", type: "follow_up" }),
    ]);
  });

  it("pauses ordinary reminders while an offer is pending", () => {
    const notifications = deriveApplicationNotifications(
      { ...baseApplication, status: "Offered" },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
    );

    expect(notifications).toEqual([]);
  });

  it.each([
    ["2026-09-23T10:00", "due_soon"],
    ["2026-09-20T17:00", "due_today"],
    ["2026-09-19T17:00", "overdue"],
  ] as const)(
    "flags an offer deadline dated %s as %s",
    (offerDeadline, expectedSeverity) => {
      const notifications = deriveApplicationNotifications(
        {
          ...baseApplication,
          offerDeadline,
          status: "Offered",
        },
        { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
        new Date("2026-09-20T12:00"),
      );

      expect(notifications).toEqual([
        expect.objectContaining({
          dueAt: offerDeadline,
          group: "offers",
          severity: expectedSeverity,
          type: "offer_deadline",
        }),
      ]);
    },
  );

  it("does not flag an offer deadline before the due-soon window", () => {
    const notifications = deriveApplicationNotifications(
      {
        ...baseApplication,
        offerDeadline: "2026-09-30T17:00",
        status: "Offered",
      },
      { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
      new Date("2026-09-20T12:00"),
    );

    expect(notifications).toEqual([]);
  });

  it("stops offer deadline reminders after the offer is accepted", () => {
    const notifications = deriveApplicationNotifications(
      {
        ...baseApplication,
        offerDeadline: "2026-09-20T17:00",
        status: "Accepted",
      },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00"),
    );

    expect(notifications).toEqual([]);
  });

  it("does not flag a follow-up before the due-soon window", () => {
    const notifications = deriveApplicationNotifications(
      { ...baseApplication, followUpDate: "2026-09-30" },
      { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
      new Date("2026-09-20T12:00:00.000Z"),
    );

    expect(notifications).toEqual([]);
  });

  it.each([
    ["2026-09-23", "due_soon"],
    ["2026-09-20", "due_today"],
    ["2026-09-19", "overdue"],
  ] as const)(
    "flags a follow-up dated %s as %s",
    (followUpDate, expectedSeverity) => {
      const notifications = deriveApplicationNotifications(
        { ...baseApplication, followUpDate },
        { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
        new Date(2026, 8, 20, 12),
      );

      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        severity: expectedSeverity,
        type: "follow_up",
      });
    },
  );

  it("creates distinct stable reminders for multiple interview records", () => {
    const interviews: Interview[] = [
      {
        id: "interview-1",
        applicationId: baseApplication.id,
        dateTime: "2026-09-21T10:00",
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
        dateTime: "2026-09-22T10:00",
        round: 2,
        type: "recruiter",
        mode: "phone",
        proctored: false,
        createdAt: baseApplication.createdAt,
        updatedAt: baseApplication.updatedAt,
      },
    ];
    const application = { ...baseApplication, status: "Interviewing" as const };
    const now = new Date("2026-09-20T12:00:00.000Z");
    const notifications = deriveApplicationNotifications(
      application,
      { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
      now,
      interviews,
    ).filter((notification) => notification.type === "interview");
    const changedTimeNotifications = deriveApplicationNotifications(
      application,
      { ...DEFAULT_USER_SETTINGS, dueSoonDays: 3 },
      now,
      [{ ...interviews[0], dateTime: "2026-09-23T10:00" }, interviews[1]],
    ).filter((notification) => notification.type === "interview");

    expect(notifications).toHaveLength(2);
    expect(notifications.map((notification) => notification.interviewId)).toEqual([
      "interview-1",
      "interview-2",
    ]);
    expect(changedTimeNotifications[0].id).toBe(notifications[0].id);
  });

  it("keeps past interview records out of active reminders", () => {
    const interview: Interview = {
      id: "interview-past",
      applicationId: baseApplication.id,
      dateTime: "2026-09-19T10:00",
      deadline: "2026-09-19T12:00",
      type: "HackerRank",
      mode: "video",
      proctored: true,
      createdAt: baseApplication.createdAt,
      updatedAt: baseApplication.updatedAt,
    };

    const notifications = deriveApplicationNotifications(
      { ...baseApplication, followUpNeeded: false, status: "Interviewing" },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
      [interview],
    );

    expect(notifications).toEqual([]);
  });

  it("reminds users about non-proctored assessment deadlines", () => {
    const interview: Interview = {
      id: "interview-take-home",
      applicationId: baseApplication.id,
      deadline: "2026-09-21T12:00",
      type: "technical",
      mode: "take-home",
      proctored: false,
      createdAt: baseApplication.createdAt,
      updatedAt: baseApplication.updatedAt,
    };

    const notifications = deriveApplicationNotifications(
      { ...baseApplication, followUpNeeded: false, status: "Interviewing" },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
      [interview],
    );

    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      interviewId: interview.id,
      type: "deadline",
    });
  });

  it("derives a reminder from canonical relative deadline timing", () => {
    const interview: Interview = {
      id: "interview-relative",
      applicationId: baseApplication.id,
      deadlineEntryMode: "2_days",
      deadlineReceivedAt: "2026-09-20T08:00:00.000Z",
      type: "technical",
      mode: "take-home",
      proctored: false,
      createdAt: baseApplication.createdAt,
      updatedAt: baseApplication.updatedAt,
    };

    const notifications = deriveApplicationNotifications(
      { ...baseApplication, followUpNeeded: false, status: "Interviewing" },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
      [interview],
    );

    expect(notifications).toEqual([
      expect.objectContaining({
        dueAt: "2026-09-22T08:00:00.000Z",
        interviewId: interview.id,
        type: "deadline",
      }),
    ]);
  });

  it("uses interview projection timing without a canonical record", () => {
    const notifications = deriveApplicationNotifications(
      {
        ...baseApplication,
        followUpNeeded: false,
        status: "Interviewing",
        interviewRound: 1,
        interviewDeadlineEntryMode: "1_day",
        interviewDeadlineReceivedAt: "2026-09-20T08:00:00.000Z",
      },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
    );

    expect(notifications).toEqual([
      expect.objectContaining({
        dueAt: "2026-09-21T08:00:00.000Z",
        type: "deadline",
      }),
    ]);
  });

  it("ignores a legacy generic deadline after migration", () => {
    const notifications = deriveApplicationNotifications(
      {
        ...baseApplication,
        deadline: "2026-09-21T12:00",
        followUpNeeded: false,
        status: "Interviewing",
        interviewRound: 1,
      },
      DEFAULT_USER_SETTINGS,
      new Date("2026-09-20T12:00:00.000Z"),
    );

    expect(notifications).toEqual([]);
  });
});

describe("selectUpcomingEvent", () => {
  const now = new Date(2026, 10, 2, 12, 0);
  const event = (id: string, dueAt: string, sortAt = 0) =>
    ({ id, dueAt, sortAt, type: "interview" }) as ReminderNotification;

  it("picks the earliest event that is still ahead", () => {
    expect(
      selectUpcomingEvent(
        [
          event("past", "2026-11-01T09:00"),
          event("later", "2026-11-09T09:00"),
          event("sooner", "2026-11-04T09:00"),
        ],
        now,
      )?.id,
    ).toBe("sooner");
  });

  it("keeps a date-only event upcoming for the rest of its day", () => {
    expect(selectUpcomingEvent([event("today", "2026-11-02")], now)?.id).toBe("today");
    expect(selectUpcomingEvent([event("earlier today", "2026-11-02T09:00")], now)).toBeUndefined();
  });

  it("orders by the event time, not the reminder's sort time", () => {
    expect(
      selectUpcomingEvent(
        [event("event later", "2026-11-09T09:00", 1), event("event sooner", "2026-11-04T09:00", 99)],
        now,
      )?.id,
    ).toBe("event sooner");
  });

  it("uses the scheduled interview time from the existing derivation", () => {
    const application = { ...baseApplication, status: "Interviewing" as const, followUpNeeded: false };
    const interview: Interview = {
      id: "interview-1",
      applicationId: application.id,
      dateTime: "2026-11-05T14:30",
      mode: "video",
      proctored: false,
      round: 1,
      type: "technical-interview",
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
    };
    const upcoming = selectUpcomingEvent(
      deriveApplicationNotifications(application, DEFAULT_USER_SETTINGS, now, [interview]),
      now,
    );

    expect(upcoming?.type).toBe("interview");
    expect(upcoming?.dueAt).toBe("2026-11-05T14:30");
  });
});

describe.each(["UTC", "Asia/Singapore", "America/Los_Angeles"])("date-only follow-up order in %s (#196)", zone => {
  afterEach(() => vi.unstubAllEnvs());

  it("sorts a follow-up from its local calendar day, after an earlier-day deadline", () => {
    vi.stubEnv("TZ", zone);
    const now = new Date(2026, 10, 10, 12);
    const followUp = deriveApplicationNotifications(
      { ...baseApplication, id: "follow-up", followUpDate: "2026-11-05" }, DEFAULT_USER_SETTINGS, now);
    const offer = deriveApplicationNotifications(
      { ...baseApplication, id: "offer", offerDeadline: "2026-11-04T18:00", status: "Offered" }, DEFAULT_USER_SETTINGS, now);
    expect(followUp.map(({ sortAt, severity }) => [sortAt, severity]))
      .toEqual([[new Date(2026, 10, 5).getTime(), "overdue"]]);
    expect(sortNotifications([...followUp, ...offer]).map(({ applicationId }) => applicationId))
      .toEqual(["offer", "follow-up"]);
  });
});

describe("keepDismissedIdsForExistingJobs (#379)", () => {
  it("drops dismissed reminders of deleted jobs and keeps those of existing and archived jobs", () => {
    const reminderId = (application: Application) =>
      deriveApplicationNotifications(
        { ...application, followUpDate: "2026-09-21" },
        DEFAULT_USER_SETTINGS,
        new Date("2026-09-20T12:00"),
      )[0].id;
    const kept = baseApplication;
    const toArchive = { ...baseApplication, id: "app-archived" };
    const deleted = { ...baseApplication, id: "app-deleted" };
    // Dismissed while active; the job was archived afterwards.
    const dismissed = [kept, toArchive, deleted].map(reminderId);
    const archived = { ...toArchive, archivedAt: "2026-09-25T00:00:00.000Z" };

    expect(keepDismissedIdsForExistingJobs(dismissed, [kept, archived])).toEqual(dismissed.slice(0, 2));
  });
});
