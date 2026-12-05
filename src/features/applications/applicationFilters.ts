import type {
  Application,
  Assessment,
  ApplicationStatus,
  Interview,
  InterviewType,
  JobType,
  Priority,
  WorkMode,
} from "../../types/application";
import type { UserSettings } from "../../types/settings";
import { getInterviewTypeLabel } from "../../lib/constants";
import { parseDateValue } from "../../lib/dateTime";
import { APPLICATION_STATUSES } from "../../lib/domain";
import { normalizeInterviewType } from "../../lib/interviews";
import { deriveApplicationNotifications } from "../../lib/reminders";

export type FollowUpFilter = "" | "needed" | "optional";
export type InterviewFilter = "" | "scheduled" | "unscheduled";
export type ContactFilter = "" | "linked" | "none";
export type DeadlineFilter = "" | "scheduled" | "blank" | "overdue" | "upcoming";
export type FollowUpPromptFilter = "" | "off" | "1" | "3" | "7" | "14_plus";
export type InterviewRoundFilter = "" | "1" | "2" | "3_plus";
export type PresenceFilter = "" | "filled" | "blank";
export type ResumeFilter = "" | "assigned" | "unassigned";
export type UpdatedAtFilter = "" | "today" | "7_days" | "30_days";
export type SortColumn =
  | "jobTitle"
  | "jobDescription"
  | "company"
  | "location"
  | "workMode"
  | "jobType"
  | "source"
  | "applicationUrl"
  | "status"
  | "dateApplied"
  | "offerDeadline"
  | "roleStartDate"
  | "roleEndDate"
  | "followUp"
  | "followUpPromptDays"
  | "interviewRound"
  | "interviewDateTime"
  | "interviewType"
  | "priority"
  | "resume"
  | "contacts"
  | "coverLetterVersion"
  | "salary"
  | "notes"
  | "updatedAt";
export type SortDirection = "ascending" | "descending";

export interface ApplicationFilters {
  applicationUrl: PresenceFilter;
  company: string;
  contacts: ContactFilter;
  coverLetterVersion: PresenceFilter;
  dateApplied: PresenceFilter;
  offerDeadline: DeadlineFilter;
  followUp: FollowUpFilter;
  followUpPromptDays: FollowUpPromptFilter;
  interview: InterviewFilter;
  interviewRound: InterviewRoundFilter;
  interviewType: InterviewType | "";
  jobDescription: PresenceFilter;
  jobType: JobType | "";
  location: string;
  notes: PresenceFilter;
  priority: Priority | "";
  resume: ResumeFilter;
  roleEndDate: PresenceFilter;
  roleStartDate: PresenceFilter;
  salary: PresenceFilter;
  source: string;
  // Several statuses can be picked; an empty list shows every status (#319).
  // A new key, not "status": older versions read "status" as one status and
  // would treat a list as a filter that matches nothing.
  statuses: ApplicationStatus[];
  updatedAt: UpdatedAtFilter;
  workMode: WorkMode | "";
}

export interface SortState {
  column: SortColumn;
  direction: SortDirection;
}

export const DEFAULT_APPLICATION_FILTERS: ApplicationFilters = {
  applicationUrl: "",
  company: "",
  contacts: "",
  coverLetterVersion: "",
  dateApplied: "",
  offerDeadline: "",
  followUp: "",
  followUpPromptDays: "",
  interview: "",
  interviewRound: "",
  interviewType: "",
  jobDescription: "",
  jobType: "",
  location: "",
  notes: "",
  priority: "",
  resume: "",
  roleEndDate: "",
  roleStartDate: "",
  salary: "",
  source: "",
  statuses: [],
  updatedAt: "",
  workMode: "",
};

export const DEFAULT_SORT_STATE: SortState = {
  column: "updatedAt",
  direction: "descending",
};

const APPLICATION_SORT_COLUMNS: SortColumn[] = [
  "jobTitle",
  "jobDescription",
  "company",
  "location",
  "workMode",
  "jobType",
  "source",
  "applicationUrl",
  "status",
  "dateApplied",
  "offerDeadline",
  "roleStartDate",
  "roleEndDate",
  "followUp",
  "followUpPromptDays",
  "interviewRound",
  "interviewDateTime",
  "interviewType",
  "priority",
  "resume",
  "contacts",
  "coverLetterVersion",
  "salary",
  "notes",
  "updatedAt",
];

export function normalizeApplicationSort(
  sort: { column?: string; direction?: string } | null | undefined,
): SortState {
  if (
    !sort?.column ||
    !APPLICATION_SORT_COLUMNS.includes(sort.column as SortColumn) ||
    (sort.direction !== "ascending" && sort.direction !== "descending")
  ) {
    return DEFAULT_SORT_STATE;
  }

  return {
    column: sort.column as SortColumn,
    direction: sort.direction,
  };
}

export function applyApplicationFilters(
  applications: Application[],
  filters: ApplicationFilters,
  interviews?: Interview[],
) {
  const interviewType = filters.interviewType
    ? normalizeInterviewType(filters.interviewType)
    : "";
  return applications.filter((application) => {
    const applicationInterviews = interviews?.filter(
      (interview) => interview.applicationId === application.id,
    );
    const hasScheduledInterview = applicationInterviews
      ? applicationInterviews.some((interview) => interview.dateTime)
      : Boolean(application.interviewDateTime);
    if (
      filters.company &&
      normalizeFilterValue(application.company) !==
        normalizeFilterValue(filters.company)
    ) {
      return false;
    }

    if (filters.statuses.length > 0 && !filters.statuses.includes(application.status)) {
      return false;
    }

    if (
      filters.followUp === "needed" &&
      !application.followUpNeeded
    ) {
      return false;
    }

    if (
      filters.followUp === "optional" &&
      application.followUpNeeded
    ) {
      return false;
    }

    if (filters.interview === "scheduled" && !hasScheduledInterview) {
      return false;
    }

    if (filters.interview === "unscheduled" && hasScheduledInterview) {
      return false;
    }

    if (
      filters.applicationUrl &&
      !matchesPresence(application.applicationUrl, filters.applicationUrl)
    ) {
      return false;
    }

    if (
      filters.coverLetterVersion &&
      !matchesPresence(
        application.coverLetterId ?? application.coverLetterVersion,
        filters.coverLetterVersion,
      )
    ) {
      return false;
    }

    if (
      filters.dateApplied &&
      !matchesPresence(application.dateApplied, filters.dateApplied)
    ) {
      return false;
    }

    if (
      filters.offerDeadline &&
      !matchesDeadline(application.offerDeadline, filters.offerDeadline)
    ) {
      return false;
    }

    if (
      filters.followUpPromptDays &&
      !matchesFollowUpPromptDays(
        application.followUpAutoResetEnabled ?? false,
        application.followUpPromptDays,
        filters.followUpPromptDays,
      )
    ) {
      return false;
    }

    if (
      filters.interviewRound &&
      !(applicationInterviews
        ? applicationInterviews.some((interview) =>
            matchesInterviewRound(interview.round, filters.interviewRound),
          )
        : matchesInterviewRound(
            application.interviewRound,
            filters.interviewRound,
          ))
    ) {
      return false;
    }

    if (
      interviewType &&
      !(applicationInterviews
        ? applicationInterviews.some(
            (interview) =>
              normalizeInterviewType(interview.type) === interviewType,
          )
        : application.interviewType !== undefined &&
          normalizeInterviewType(application.interviewType) ===
            interviewType)
    ) {
      return false;
    }

    if (
      filters.jobDescription &&
      !matchesPresence(application.jobDescription, filters.jobDescription)
    ) {
      return false;
    }

    if (filters.notes && !matchesPresence(application.notes, filters.notes)) {
      return false;
    }

    if (filters.resume === "assigned" && !application.resumeId) {
      return false;
    }

    if (filters.resume === "unassigned" && application.resumeId) {
      return false;
    }

    if (filters.source && application.source !== filters.source) {
      return false;
    }

    if (filters.jobType && application.jobType !== filters.jobType) {
      return false;
    }

    if (
      filters.location &&
      normalizeFilterValue(application.location) !==
        normalizeFilterValue(filters.location)
    ) {
      return false;
    }

    if (filters.priority && application.priority !== filters.priority) {
      return false;
    }

    if (filters.workMode && application.workMode !== filters.workMode) {
      return false;
    }

    if (
      filters.roleEndDate &&
      !matchesPresence(application.roleEndDate, filters.roleEndDate)
    ) {
      return false;
    }

    if (
      filters.roleStartDate &&
      !matchesPresence(application.roleStartDate, filters.roleStartDate)
    ) {
      return false;
    }

    if (filters.salary && !matchesPresence(application.salary, filters.salary)) {
      return false;
    }

    if (filters.contacts === "linked" && application.contactsCount <= 0) {
      return false;
    }

    if (filters.contacts === "none" && application.contactsCount > 0) {
      return false;
    }

    if (
      filters.updatedAt &&
      !matchesUpdatedAt(application.updatedAt, filters.updatedAt)
    ) {
      return false;
    }

    return true;
  });
}

export function normalizeApplicationFilters(
  filters: (Partial<ApplicationFilters> & { status?: unknown }) | null | undefined,
): ApplicationFilters {
  // Filters saved before #319 hold one status under "status". Drop that key so
  // it is not saved again alongside "statuses".
  const { status: legacyStatus, ...rest } = filters ?? {};
  const statuses: unknown[] = Array.isArray(rest.statuses) ? rest.statuses : legacyStatus ? [legacyStatus] : [];
  return {
    ...DEFAULT_APPLICATION_FILTERS,
    ...rest,
    statuses: statuses.filter((status): status is ApplicationStatus => APPLICATION_STATUSES.includes(status as ApplicationStatus)),
    interviewType:
      rest.interviewType &&
      normalizeInterviewType(rest.interviewType) !== "online-assessment"
        ? normalizeInterviewType(rest.interviewType)
        : "",
  };
}

// Keeps an active filter value listed even when the current results no longer
// contain it, such as a company picked from a cleared cross-archive search.
export function includeSelectedFilterOption(
  options: string[],
  selected: string,
) {
  return selected && !options.includes(selected)
    ? [...options, selected]
    : options;
}

export function getApplicationFilterOptions(
  applications: Application[],
  field: "company" | "location",
) {
  const optionsByNormalizedValue = new Map<string, string>();

  for (const application of applications) {
    const displayValue = application[field]?.trim().replace(/\s+/g, " ");
    const normalizedValue = normalizeFilterValue(displayValue);

    if (displayValue && !optionsByNormalizedValue.has(normalizedValue)) {
      optionsByNormalizedValue.set(normalizedValue, displayValue);
    }
  }

  return [...optionsByNormalizedValue.values()].sort((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: "base" }),
  );
}

export function isNeedsAttention(
  application: Application,
  settings: UserSettings,
  now = new Date(),
  interviews?: Interview[],
  assessments?: Assessment[],
) {
  return (
    deriveApplicationNotifications(
      application,
      settings,
      now,
      interviews,
      assessments,
    ).length > 0
  );
}

export function sortApplications(
  applications: Application[],
  sort: SortState,
) {
  const directionMultiplier = sort.direction === "ascending" ? 1 : -1;

  return [...applications].sort((left, right) => {
    const leftValue = getSortValue(left, sort.column);
    const rightValue = getSortValue(right, sort.column);

    if (leftValue < rightValue) {
      return -1 * directionMultiplier;
    }

    if (leftValue > rightValue) {
      return 1 * directionMultiplier;
    }

    return left.jobTitle.localeCompare(right.jobTitle);
  });
}

function getSortValue(application: Application, column: SortColumn) {
  if (column === "followUp") {
    return parseDateValue(application.followUpDate)?.getTime() ?? 0;
  }

  if (
    column === "dateApplied" ||
    column === "offerDeadline" ||
    column === "roleStartDate" ||
    column === "roleEndDate" ||
    column === "interviewDateTime" ||
    column === "updatedAt"
  ) {
    return parseDateValue(application[column])?.getTime() ?? 0;
  }

  if (column === "followUpPromptDays") {
    return application.followUpAutoResetEnabled
      ? (application.followUpPromptDays ?? 7)
      : 0;
  }

  if (column === "interviewRound") {
    return application.interviewRound ?? 0;
  }

  if (column === "contacts") {
    return application.contactsCount;
  }

  if (column === "resume") {
    return application.resumeId ?? "";
  }

  return String(application[column] ?? "").toLowerCase();
}

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function matchesPresence(value: string | undefined, filter: PresenceFilter) {
  const hasValue = Boolean(value?.trim());

  if (filter === "filled") {
    return hasValue;
  }

  if (filter === "blank") {
    return !hasValue;
  }

  return true;
}

function normalizeFilterValue(value: string | undefined) {
  return value?.trim().replace(/\s+/g, " ").toLocaleLowerCase() ?? "";
}

function matchesDeadline(value: string | undefined, filter: DeadlineFilter) {
  if (filter === "scheduled" || filter === "blank") {
    return matchesPresence(value, filter === "scheduled" ? "filled" : "blank");
  }

  if (!value) {
    return false;
  }

  const parsed = parseDateValue(value);

  if (!parsed) {
    return false;
  }

  const today = startOfDay(new Date());
  const deadline = startOfDay(parsed);

  if (filter === "overdue") {
    return deadline < today;
  }

  return deadline >= today && deadline <= addDays(today, 7);
}

function matchesFollowUpPromptDays(
  enabled: boolean,
  value: number | undefined,
  filter: FollowUpPromptFilter,
) {
  if (filter === "off") {
    return !enabled;
  }

  if (!enabled) {
    return false;
  }

  const days = value ?? 7;

  if (filter === "14_plus") {
    return days >= 14;
  }

  return days === Number(filter);
}

function matchesInterviewRound(
  value: number | undefined,
  filter: InterviewRoundFilter,
) {
  const round = value ?? 0;

  if (filter === "3_plus") {
    return round >= 3;
  }

  return round === Number(filter);
}

function matchesUpdatedAt(value: string, filter: UpdatedAtFilter) {
  const today = startOfDay(new Date());
  const updatedAt = startOfDay(new Date(value));

  if (filter === "today") {
    return updatedAt.getTime() === today.getTime();
  }

  if (filter === "7_days") {
    return updatedAt >= addDays(today, -7);
  }

  if (filter === "30_days") {
    return updatedAt >= addDays(today, -30);
  }

  return true;
}

export function countActiveFilters(
  filters: ApplicationFilters,
  needsAttentionOnly: boolean,
) {
  return [
    filters.applicationUrl,
    filters.company,
    filters.contacts,
    filters.coverLetterVersion,
    filters.dateApplied,
    filters.offerDeadline,
    filters.statuses.length > 0,
    filters.followUp,
    filters.followUpPromptDays,
    filters.interview,
    filters.interviewRound,
    filters.interviewType,
    filters.jobDescription,
    filters.resume,
    filters.source,
    filters.jobType,
    filters.location,
    filters.notes,
    filters.priority,
    filters.roleEndDate,
    filters.roleStartDate,
    filters.salary,
    filters.updatedAt,
    filters.workMode,
    needsAttentionOnly,
  ].filter(Boolean).length;
}

// Filter names and option labels, shared by the Filters dialog and the active
// filter chips (#320) so the two never disagree. Keys follow the dialog order.
export const FILTER_LABELS: Record<keyof ApplicationFilters, string> = {
  company: "Company",
  location: "Location",
  dateApplied: "Applied date",
  jobType: "Job type",
  workMode: "Work mode",
  updatedAt: "Last updated",
  statuses: "Status",
  followUp: "Follow-up",
  interview: "Scheduled stage",
  jobDescription: "Job description",
  applicationUrl: "Application URL",
  offerDeadline: "Offer deadline",
  roleStartDate: "Role start date",
  roleEndDate: "Role end date",
  followUpPromptDays: "Follow-up auto-reset",
  interviewRound: "Round",
  interviewType: "Stage type",
  resume: "Resume",
  contacts: "Contacts",
  coverLetterVersion: "Cover letter",
  salary: "Salary / Pay",
  notes: "Notes",
  source: "Source",
  priority: "Priority",
};

export const PRESENCE_FILTER_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "filled", label: "Has value" },
  { value: "blank", label: "Blank" },
];

export const FILTER_OPTIONS = {
  followUp: [{ value: "needed", label: "Needed" }, { value: "optional", label: "Optional" }],
  interview: [{ value: "scheduled", label: "Scheduled" }, { value: "unscheduled", label: "Not scheduled" }],
  jobType: [{ value: "internship", label: "Internship" }, { value: "part-time", label: "Part-time" }, { value: "full-time", label: "Full-time" }, { value: "contract", label: "Contract" }, { value: "other", label: "Other" }],
  workMode: [{ value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "Onsite" }, { value: "unknown", label: "Unknown" }],
  updatedAt: [{ value: "today", label: "Today" }, { value: "7_days", label: "Past 7 days" }, { value: "30_days", label: "Past 30 days" }],
  offerDeadline: [{ value: "scheduled", label: "Scheduled" }, { value: "blank", label: "Blank" }, { value: "overdue", label: "Overdue" }, { value: "upcoming", label: "Next 7 days" }],
  followUpPromptDays: [{ value: "off", label: "Off" }, { value: "1", label: "1 day" }, { value: "3", label: "3 days" }, { value: "7", label: "7 days" }, { value: "14_plus", label: "14+ days" }],
  interviewRound: [{ value: "1", label: "Round 1" }, { value: "2", label: "Round 2" }, { value: "3_plus", label: "Round 3+" }],
  resume: [{ value: "assigned", label: "Assigned" }, { value: "unassigned", label: "Unassigned" }],
  contacts: [{ value: "linked", label: "Linked" }, { value: "none", label: "None" }],
  priority: [{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }],
} satisfies Partial<Record<keyof ApplicationFilters, ReadonlyArray<{ value: string; label: string }>>>;

const PRESENCE_FILTER_KEYS = new Set<keyof ApplicationFilters>([
  "applicationUrl", "coverLetterVersion", "dateApplied", "jobDescription", "notes", "roleEndDate", "roleStartDate", "salary",
]);

export interface ActiveFilterChip {
  id: string;
  label: string;
  // The filter change that removes only this chip's value.
  remove: Partial<ApplicationFilters>;
}

// One chip per active filter value; each picked status gets its own chip.
export function getActiveFilterChips(filters: ApplicationFilters): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  for (const key of Object.keys(FILTER_LABELS) as (keyof ApplicationFilters)[]) {
    if (key === "statuses") {
      for (const status of filters.statuses) {
        chips.push({
          id: `status:${status}`,
          label: `${FILTER_LABELS.statuses}: ${status}`,
          remove: { statuses: filters.statuses.filter((item) => item !== status) },
        });
      }
      continue;
    }
    const value = filters[key] as string;
    if (!value) continue;
    const options: ReadonlyArray<{ value: string; label: string }> | undefined = PRESENCE_FILTER_KEYS.has(key)
      ? PRESENCE_FILTER_OPTIONS
      : FILTER_OPTIONS[key as keyof typeof FILTER_OPTIONS];
    const valueLabel = key === "interviewType"
      ? getInterviewTypeLabel(value as InterviewType)
      : options?.find((option) => option.value === value)?.label ?? value;
    chips.push({ id: key, label: `${FILTER_LABELS[key]}: ${valueLabel}`, remove: { [key]: DEFAULT_APPLICATION_FILTERS[key] } });
  }
  return chips;
}
