import type { Application, Assessment, Interview } from "../types/application";
import type { NotificationState, UserSettings } from "../types/settings";
import { displayTimeZone, parseDateValue, wallTimeIn } from "./dateTime";
import { createDateStamp } from "./domain";
import { calculateInterviewDeadline } from "./interviews";

export type ReminderSeverity = "overdue" | "due_today" | "due_soon" | "upcoming";
export type NotificationType =
  | "follow_up"
  | "interview"
  | "deadline"
  | "assessment_start"
  | "assessment_deadline"
  | "offer_deadline"
  | "flagged";
export type NotificationGroup =
  "followups" | "interviews" | "assessments" | "offers" | "other";

export interface ReminderNotification {
  application: Application;
  applicationId: string;
  body: string;
  dueAt?: string;
  group: NotificationGroup;
  id: string;
  interviewId?: string;
  assessmentId?: string;
  severity: ReminderSeverity;
  sortAt: number;
  title: string;
  type: NotificationType;
}

const FINAL_STATUSES = new Set(["Accepted", "Rejected", "Withdrawn"]);

export function calculateFollowUpDueDate(application: Application) {
  return application.followUpDate;
}

export function classifyReminderSeverity(
  dueAt: string | Date,
  dueSoonDays: number,
  now = new Date(),
): ReminderSeverity {
  const dueDate = dueAt instanceof Date ? dueAt : parseDateValue(dueAt);

  const days = daysFromToday(dueAt, now);

  if (!dueDate || days === undefined) {
    return "upcoming";
  }

  if (days < 0) {
    return "overdue";
  }

  if (days === 0) {
    return "due_today";
  }

  if (dueDate <= addDays(now, dueSoonDays)) {
    return "due_soon";
  }

  return "upcoming";
}

export function deriveReminderNotifications({
  applications,
  interviews,
  assessments,
  notificationState,
  settings,
  includeArchived = false,
  now = new Date(),
}: {
  applications: Application[];
  interviews?: Interview[];
  assessments?: Assessment[];
  includeArchived?: boolean;
  notificationState: NotificationState;
  now?: Date;
  settings: UserSettings;
}) {
  const dismissedIds = new Set(notificationState.dismissedNotificationIds);
  const notifications = applications
    .filter((application) => includeArchived || !application.archivedAt)
    .flatMap((application) =>
      deriveApplicationNotifications(
        application,
        settings,
        now,
        interviews?.filter(
          (interview) => interview.applicationId === application.id,
        ),
        assessments?.filter((item) => item.applicationId === application.id),
      ),
    )
    .filter((notification) => !dismissedIds.has(notification.id));

  return sortNotifications(notifications);
}

export function deriveNeedsAttentionApplicationIds({
  applications,
  interviews,
  assessments,
  settings,
  now = new Date(),
}: {
  applications: Application[];
  interviews?: Interview[];
  assessments?: Assessment[];
  now?: Date;
  settings: UserSettings;
}) {
  return new Set(
    applications
      .filter((application) => !application.archivedAt)
      .flatMap((application) =>
        deriveApplicationNotifications(
          application,
          settings,
          now,
          interviews?.filter(
            (interview) => interview.applicationId === application.id,
          ),
          assessments?.filter((item) => item.applicationId === application.id),
        ),
      )
      .map((notification) => notification.applicationId),
  );
}

export function deriveApplicationNotifications(
  application: Application,
  settings: UserSettings,
  now = new Date(),
  interviews?: Interview[],
  assessments: Assessment[] = [],
): ReminderNotification[] {
  if (
    application.archivedAt ||
    FINAL_STATUSES.has(application.status)
  ) {
    return [];
  }

  if (application.status === "Offered") {
    return [
      ...deriveOfferDeadlineNotification(application, settings, now),
      ...deriveFollowUpNotification(application, settings, now),
      ...deriveAssessmentNotifications(application, assessments, settings, now),
    ];
  }

  const notifications: ReminderNotification[] = [
    ...deriveAssessmentNotifications(application, assessments, settings, now),
    ...deriveFollowUpNotification(application, settings, now),
  ];

  const interviewRecords =
    interviews ?? getProjectedInterviewRecords(application);

  interviewRecords.forEach((interview) => {
    const interviewDate = parseDateValue(interview.dateTime);
    const roundLabel = interview.round ? ` ${interview.round}` : "";

    if (
      settings.includeUpcomingInterviewsInAttention &&
      application.status === "Interviewing" &&
      interview.dateTime &&
      interviewDate &&
      interviewDate >= now
    ) {
      const severity = classifyReminderSeverity(
        interviewDate,
        settings.dueSoonDays,
        now,
      );

      notifications.push({
        application,
        applicationId: application.id,
        body: [application.company, severityLabel(severity)]
          .filter(Boolean)
          .join(" / "),
        dueAt: interview.dateTime,
        group: "interviews",
        id: buildNotificationId(application.id, "interview", interview.id),
        interviewId: interview.id,
        severity,
        sortAt: interviewDate.getTime(),
        title: `Scheduled stage${roundLabel} for ${application.jobTitle}`,
        type: "interview",
      });
    }

    const deadline = calculateInterviewDeadline(interview);
    const deadlineDate = parseDateValue(deadline);

    if (
      application.status === "Interviewing" &&
      deadline &&
      deadlineDate &&
      deadlineDate >= now
    ) {
      const severity = classifyReminderSeverity(
        deadlineDate,
        settings.dueSoonDays,
        now,
      );

      notifications.push({
        application,
        applicationId: application.id,
        body: [application.company, severityLabel(severity)]
          .filter(Boolean)
          .join(" / "),
        dueAt: deadline,
        group: "interviews",
        id: buildNotificationId(application.id, "deadline", interview.id),
        interviewId: interview.id,
        severity,
        sortAt: deadlineDate.getTime(),
        title: `Stage${roundLabel} deadline for ${application.jobTitle}`,
        type: "deadline",
      });
    }
  });

  return notifications;
}

export function deriveAssessmentNotifications(
  application: Application,
  assessments: Assessment[],
  settings: UserSettings,
  now = new Date(),
): ReminderNotification[] {
  if (application.archivedAt || FINAL_STATUSES.has(application.status))
    return [];
  return assessments
    .filter(
      (item) =>
        item.applicationId === application.id &&
        item.progress !== "submitted" &&
        item.progress !== "cancelled",
    )
    .flatMap((assessment): ReminderNotification[] => {
      const events: ReminderNotification[] = [];
      const title = `Assessment ${assessment.number}${assessment.name ? ` · ${assessment.name}` : ""}`;
      const base = {
        application,
        applicationId: application.id,
        assessmentId: assessment.id,
        group: "assessments" as const,
      };
      const start = parseDateValue(assessment.scheduledStart);
      if (
        start &&
        assessment.scheduledStart &&
        start >= now &&
        settings.includeUpcomingInterviewsInAttention
      ) {
        const severity = classifyReminderSeverity(
          start,
          settings.dueSoonDays,
          now,
        );
        events.push({
          ...base,
          id: assessmentReminderId(assessment, "assessment_start"),
          type: "assessment_start",
          dueAt: assessment.scheduledStart,
          severity,
          sortAt: start.getTime(),
          title: `${title} scheduled for ${application.jobTitle}`,
          body: [application.company, severityLabel(severity)]
            .filter(Boolean)
            .join(" / "),
        });
      }
      const dueDate = parseDateValue(assessment.deadline);
      if (dueDate && assessment.deadline) {
        const severity =
          dueDate < now
            ? "overdue"
            : classifyReminderSeverity(dueDate, settings.dueSoonDays, now);
        events.push({
          ...base,
          id: assessmentReminderId(assessment, "assessment_deadline"),
          type: "assessment_deadline",
          severity,
          dueAt: assessment.deadline,
          sortAt: dueDate.getTime(),
          title: `${title} deadline for ${application.jobTitle}`,
          body: [application.company, severityLabel(severity)]
            .filter(Boolean)
            .join(" / "),
        });
      }
      return events;
    });
}

function deriveOfferDeadlineNotification(
  application: Application,
  settings: UserSettings,
  now: Date,
): ReminderNotification[] {
  if (!application.offerDeadline) {
    return [];
  }

  const deadlineDate = parseDateValue(application.offerDeadline);

  if (!deadlineDate) {
    return [];
  }

  const severity = classifyReminderSeverity(
    deadlineDate,
    settings.dueSoonDays,
    now,
  );

  if (severity === "upcoming") {
    return [];
  }

  return [
    {
      application,
      applicationId: application.id,
      body: [application.company, severityLabel(severity)]
        .filter(Boolean)
        .join(" / "),
      dueAt: application.offerDeadline,
      group: "offers",
      id: buildNotificationId(
        application.id,
        "offer_deadline",
        application.offerDeadline,
      ),
      severity,
      sortAt: deadlineDate.getTime(),
      title: `Offer deadline for ${application.jobTitle}`,
      type: "offer_deadline",
    },
  ];
}

function getProjectedInterviewRecords(application: Application): Interview[] {
  if (
    !application.interviewDateTime &&
    !application.interviewDeadline &&
    !application.interviewRound &&
    !application.interviewType &&
    !application.interviewMode &&
    !application.interviewDeadlineEntryMode &&
    !application.interviewDeadlineReceivedAt
  ) {
    return [];
  }

  return [
    {
      id: `projected-${application.id}`,
      applicationId: application.id,
      dateTime: application.interviewDateTime,
      deadline: application.interviewDeadline,
      deadlineEntryMode: application.interviewDeadlineEntryMode,
      deadlineReceivedAt: application.interviewDeadlineReceivedAt,
      location: application.interviewLocation,
      meetingUrl: application.interviewMeetingUrl,
      mode: application.interviewMode ?? "unknown",
      platform: application.interviewPlatform,
      proctored: application.interviewProctored,
      round: application.interviewRound,
      type: application.interviewType ?? "unknown",
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
    },
  ];
}

// The next event still ahead, timed by the event itself (dueAt) rather than by
// when its reminder appears. Date-only events stay upcoming until their day ends.
export function selectUpcomingEvent(
  notifications: ReminderNotification[],
  now = new Date(),
) {
  const today = createDateStamp(now);
  let upcoming: { at: number; notification: ReminderNotification } | undefined;

  for (const notification of notifications) {
    const dueDate = parseDateValue(notification.dueAt);
    const dateOnly = isDateOnly(notification.dueAt ?? "");

    if (!dueDate || (dateOnly ? notification.dueAt! < today : dueDate < now)) {
      continue;
    }

    if (!upcoming || dueDate.getTime() < upcoming.at) {
      upcoming = { at: dueDate.getTime(), notification };
    }
  }

  return upcoming?.notification;
}

export function sortNotifications(notifications: ReminderNotification[]) {
  const severityRank: Record<ReminderSeverity, number> = {
    overdue: 0,
    due_today: 1,
    due_soon: 2,
    upcoming: 3,
  };

  return [...notifications].sort((left, right) => {
    const severityDifference =
      severityRank[left.severity] - severityRank[right.severity];

    if (severityDifference !== 0) {
      return severityDifference;
    }

    if (left.sortAt !== right.sortAt) {
      return left.sortAt - right.sortAt;
    }

    return left.title.localeCompare(right.title);
  });
}

export function severityLabel(severity: ReminderSeverity) {
  if (severity === "overdue") {
    return "overdue";
  }

  if (severity === "due_today") {
    return "due today";
  }

  if (severity === "due_soon") {
    return "due soon";
  }

  return "upcoming";
}

function deriveFollowUpNotification(
  application: Application,
  settings: UserSettings,
  now: Date,
): ReminderNotification[] {
  const followUpDueDate = calculateFollowUpDueDate(application);

  if (!followUpDueDate) {
    return [];
  }

  const severity = classifyReminderSeverity(
    followUpDueDate,
    settings.dueSoonDays,
    now,
  );

  if (severity === "upcoming") {
    return [];
  }

  return [
    {
      application,
      applicationId: application.id,
      body: [application.company, severityLabel(severity)]
        .filter(Boolean)
        .join(" / "),
      dueAt: followUpDueDate,
      group: "followups",
      id: buildNotificationId(application.id, "follow_up", followUpDueDate),
      severity,
      sortAt: parseDateValue(followUpDueDate)?.getTime() ?? 0,
      title: `Follow up on ${application.jobTitle}`,
      type: "follow_up",
    },
  ];
}

function buildNotificationId(
  applicationId: string,
  type: NotificationType,
  sourceValue?: string,
) {
  return `${type}:${applicationId}:${sourceValue ?? "none"}`;
}

// An assessment converted from an interview keeps the interview's reminder IDs,
// so reminders dismissed before the conversion stay dismissed.
function assessmentReminderId(
  { applicationId, id, legacyInterview }: Assessment,
  type: "assessment_start" | "assessment_deadline",
) {
  const legacyType = type === "assessment_start" ? "interview" : "deadline";
  return buildNotificationId(applicationId, legacyInterview ? legacyType : type, id);
}

type ReminderSources = { interviews: Interview[]; assessments?: Assessment[] };

// Interview and assessment reminder IDs don't contain the date, so a dismissal
// would also hide the new date (#407). Offer and follow-up IDs do contain it.
export function dropRescheduledDismissals(
  dismissedIds: string[],
  before: ReminderSources,
  after: ReminderSources,
) {
  if (dismissedIds.length === 0) return dismissedIds;
  const oldTimes = reminderTimes(before);
  const newTimes = reminderTimes(after);
  return dismissedIds.filter((id) => !newTimes.has(id) || oldTimes.get(id) === newTimes.get(id));
}

function reminderTimes({ interviews, assessments = [] }: ReminderSources) {
  const times = new Map<string, number | undefined>();
  // Compare moments, so saving the same time in another format changes nothing.
  const set = (id: string, value?: string) => times.set(id, parseDateValue(value)?.getTime());
  for (const interview of interviews) {
    set(buildNotificationId(interview.applicationId, "interview", interview.id), interview.dateTime);
    set(buildNotificationId(interview.applicationId, "deadline", interview.id), calculateInterviewDeadline(interview));
  }
  for (const assessment of assessments) {
    set(assessmentReminderId(assessment, "assessment_start"), assessment.scheduledStart);
    set(assessmentReminderId(assessment, "assessment_deadline"), assessment.deadline);
  }
  return times;
}

// Drops dismissed IDs whose job no longer exists, so the saved list doesn't
// grow forever (#379). Archived jobs are still in `applications`, so theirs stay.
export function keepDismissedIdsForExistingJobs(
  dismissedIds: string[],
  applications: Application[],
) {
  const applicationIds = new Set(applications.map((application) => application.id));
  return dismissedIds.filter((id) => applicationIds.has(id.split(":")[1]));
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

// Whole calendar days from today to a date: negative in the past, undefined
// when it can't be read. Shared by reminders and filters so they agree (#413).
export function daysFromToday(value: string | Date, now = new Date()) {
  const date = value instanceof Date ? value : parseDateValue(value);
  if (!date || Number.isNaN(date.getTime())) return undefined;
  // Date-only values are made from this device's day, so they count by it.
  const dateOnly = typeof value === "string" && isDateOnly(value);
  const today = dateOnly ? createDateStamp(now) : dayIn(now);
  const day = dateOnly ? value : dayIn(date);
  return (Date.parse(day) - Date.parse(today)) / 86_400_000;
}

// The calendar day ("2026-12-10") of a moment in the display time zone, so
// "due today" matches the date the app shows (#401).
function dayIn(date: Date) {
  return wallTimeIn(displayTimeZone(), date.getTime()).slice(0, 10);
}

function isDateOnly(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
