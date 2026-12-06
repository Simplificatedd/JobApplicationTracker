import {
  TRACKER_DATA_VERSION,
  type StorageSnapshot,
} from "../storage/StorageAdapter";
import type {
  Activity,
  Assessment,
  Application,
  ApplicationContact,
  CoverLetterMetadata,
  Interview,
  ResumeMetadata,
} from "../types/application";
import { normalizeUserSettings } from "./domain";
import {
  ASSESSMENT_TYPES,
  ASSESSMENT_PROGRESS,
  ASSESSMENT_RESULTS,
} from "./assessments";
import { normalizeSnapshot } from "../storage/normalizeSnapshot";
import { serializeCloudSnapshot } from "../storage/snapshotSize";
import { MAX_DOCUMENT_LIBRARY_BYTES, remapRestoreFiles } from "../storage/restoreFiles";
import { MAX_RESUME_FILE_BYTES } from "./resumeFiles";

export const BACKUP_SCHEMA_VERSION = 3;
const LEGACY_BACKUP_SCHEMA_VERSION = 1;
// 100 MiB of binary files expands to ~134 MiB in base64. Allow room for
// snapshot metadata, payload keys, escaping and legacy pretty-printed JSON.
export const MAX_BACKUP_FILE_BYTES = 140 * 1024 * 1024;
const MAX_BACKUP_RECORDS_PER_COLLECTION = 50_000;

export interface ResumeFileBackup {
  dataBase64: string;
  mimeType: string;
  storageKey: string;
}

export interface TrackerBackup {
  coverLetterFiles: ResumeFileBackup[];
  exportedAt: string;
  resumeFiles: ResumeFileBackup[];
  schemaVersion:
    | typeof LEGACY_BACKUP_SCHEMA_VERSION
    | 2
    | typeof BACKUP_SCHEMA_VERSION;
  snapshot: StorageSnapshot;
}

export interface BackupImportPreview {
  activities: number;
  applications: number;
  contacts: number;
  coverLetterFiles: number;
  coverLetters: number;
  interviews: number;
  assessments: number;
  resumeFiles: number;
  resumes: number;
}

function createBackup({
  coverLetterFiles = [],
  resumeFiles,
  snapshot,
}: {
  coverLetterFiles?: ResumeFileBackup[];
  resumeFiles: ResumeFileBackup[];
  snapshot: StorageSnapshot;
}) {
  return {
    coverLetterFiles,
    exportedAt: new Date().toISOString(),
    resumeFiles,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    snapshot: { ...snapshot, assessments: snapshot.assessments ?? [] },
  } satisfies TrackerBackup;
}

export async function createBackupFile(options: Parameters<typeof createBackup>[0]) {
  return new Blob([JSON.stringify(createBackup(options), null, 2)], {
    type: "application/json",
  });
}

// The raw serializer above also serves recovery exports, which deliberately
// preserve data that may exceed today's restore constraints.
export async function createFullBackupFile(options: Parameters<typeof createBackupFile>[0]) {
  const backup = normalizeBackup(createBackup(options));
  const { resumeFiles, coverLetterFiles, ...header } = backup;
  const parts: BlobPart[] = [JSON.stringify(header).slice(0, -1)];
  // Keep payload strings as separate Blob parts instead of allocating an entire
  // base64-filled JSON string, Blob, text copy and parsed copy during export.
  for (const [name, files] of [["resumeFiles", resumeFiles], ["coverLetterFiles", coverLetterFiles]] as const) {
    parts.push(`,"${name}":[`);
    files.forEach(({ dataBase64, ...metadata }, index) => {
      if (index) parts.push(",");
      parts.push(JSON.stringify(metadata).slice(0, -1), ',"dataBase64":');
      if (/[\t\n\f\r]/.test(dataBase64)) parts.push(JSON.stringify(dataBase64));
      else parts.push('"', dataBase64, '"');
      parts.push("}");
    });
    parts.push("]");
  }
  parts.push("}");
  const file = new Blob(parts, { type: "application/json" });
  if (file.size > MAX_BACKUP_FILE_BYTES) throw new Error("Tracker backup exceeds the 140 MiB JSON limit.");
  return file;
}

export async function blobToBase64(blob: Blob) {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Resume file could not be read."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });

  return dataUrl.split(",", 2)[1] ?? "";
}

export function base64ToBlob(dataBase64: string, mimeType: string) {
  const encoded = compactBase64(dataBase64);
  const firstPadding = encoded.indexOf("=");
  if (firstPadding !== -1 && firstPadding < encoded.length - 2) {
    throw new Error("Invalid base64 document payload.");
  }
  const chunks: ArrayBuffer[] = [];

  // Encoded chunks align to groups of four. This bounds temporary decoded
  // strings and avoids one Blob part and a copied buffer per 1 KiB of data.
  for (let index = 0; index < encoded.length; index += 64 * 1024) {
    const binary = atob(encoded.slice(index, index + 64 * 1024));
    const bytes = new Uint8Array(binary.length);

    for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
      bytes[byteIndex] = binary.charCodeAt(byteIndex);
    }

    chunks.push(bytes.buffer);
  }

  return new Blob(chunks, { type: mimeType });
}

export async function parseBackupFile(file: Blob) {
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error("Tracker backup files must be 140 MiB or smaller. See docs/backups.md for recovery.");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error("Choose a valid tracker backup JSON file.");
  }

  return normalizeBackup(parsed);
}

function normalizeBackup(parsed: unknown): TrackerBackup {
  const validationError = getBackupValidationError(parsed);

  if (validationError) {
    throw new Error(validationError);
  }

  const backup = parsed as TrackerBackup;
  const normalized = {
    ...backup,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    snapshot: normalizeSnapshot({
      ...backup.snapshot,
      // Backup schema governs historical Offered semantics, even when the
      // snapshot omitted its data version. Future versions were rejected above.
      dataVersion: backup.schemaVersion === 1 ? 1 : 2,
      settings: normalizeUserSettings(backup.snapshot.settings),
    }),
  } satisfies TrackerBackup;
  // Migration can add fields, children and projections. Validate its output too.
  // Payload strings were checked above and are unchanged by normalization.
  const normalizedError = getBackupValidationError(normalized, false);
  if (normalizedError) throw new Error(normalizedError);
  // Fresh staging keys may be longer than a legacy key. Include that growth in
  // preview/export validation so import cannot discover a new size failure.
  serializeCloudSnapshot(remapRestoreFiles(normalized.snapshot, [
    ...normalized.resumeFiles, ...normalized.coverLetterFiles,
  ]).snapshot);
  return normalized;
}

// Validation pairs every uploaded document (fileSize > 0) with one payload, so
// counting uploads gives the same file count for a parsed backup and live data.
export function getBackupImportPreview(
  snapshot: StorageSnapshot,
): BackupImportPreview {
  return {
    activities: snapshot.activities.length,
    applications: snapshot.applications.length,
    contacts: snapshot.contacts.length,
    coverLetterFiles: snapshot.coverLetters.filter((item) => item.fileSize > 0).length,
    coverLetters: snapshot.coverLetters.length,
    interviews: snapshot.interviews.length,
    assessments: (snapshot.assessments ?? []).length,
    resumeFiles: snapshot.resumes.filter((item) => item.fileSize > 0).length,
    resumes: snapshot.resumes.length,
  };
}

export interface BackupImportComparison {
  current: BackupImportPreview;
  incoming: BackupImportPreview;
}

export function getBackupImportWarning({ current, incoming }: BackupImportComparison) {
  if (current.applications === 0) return null;
  if (incoming.applications === 0) return "This backup has no applications.";
  return incoming.applications < current.applications / 2
    ? `This backup has far fewer applications than you have now (${current.applications} → ${incoming.applications}).`
    : null;
}

export function createApplicationsCsv({
  applications,
  coverLetters = [],
  resumes,
}: {
  applications: Application[];
  coverLetters?: CoverLetterMetadata[];
  resumes: ResumeMetadata[];
}) {
  const resumeById = new Map(resumes.map((resume) => [resume.id, resume]));
  const coverLetterById = new Map(
    coverLetters.map((coverLetter) => [coverLetter.id, coverLetter]),
  );
  const rows = applications.map((application) => [
    application.company,
    application.jobTitle,
    application.status,
    application.dateApplied,
    application.followUpNeeded ? "compulsory" : "optional",
    application.followUpDate,
    application.followUpAutoResetEnabled ? "yes" : "no",
    application.followUpPromptDays?.toString(),
    application.interviewDateTime,
    application.interviewDeadline,
    application.offerDeadline,
    application.source,
    application.location,
    application.jobType,
    application.applicationUrl,
    application.resumeId
      ? (resumeById.get(application.resumeId)?.displayName ?? "Missing resume")
      : "",
    application.coverLetterId
      ? (coverLetterById.get(application.coverLetterId)?.displayName ??
        "Missing cover letter")
      : application.coverLetterVersion,
    application.notes,
    application.archivedAt ? "yes" : "no",
    application.workMode,
    application.priority,
    application.salary,
    application.roleStartDate,
    application.roleEndDate,
    application.contactsCount.toString(),
    application.jobDescription,
  ]);
  const header = [
    "company",
    "job_title",
    "status",
    "applied_date",
    "follow_up_requirement",
    "follow_up_date",
    "follow_up_auto_reset",
    "follow_up_prompt_days",
    "interview_date_time",
    "interview_deadline",
    "offer_deadline",
    "source",
    "location",
    "job_type",
    "application_url",
    "resume",
    "cover_letter",
    "notes",
    "archived",
    "work_mode",
    "priority",
    "salary",
    "role_start_date",
    "role_end_date",
    "contacts_count",
    "job_description",
  ];
  // BOM so Excel reads the file as UTF-8 instead of the system code page.
  const csv = "\uFEFF" + [header, ...rows].map(toCsvRow).join("\n");

  return new Blob([csv], { type: "text/csv;charset=utf-8" });
}

function getBackupValidationError(value: unknown, validateFileContents = true) {
  if (!isRecord(value) || value.schemaVersion === undefined) {
    return "This file is not a tracker backup. Choose a .json file exported from Settings → Backup and export.";
  }

  if (
    value.schemaVersion !== LEGACY_BACKUP_SCHEMA_VERSION &&
    value.schemaVersion !== 2 &&
    value.schemaVersion !== BACKUP_SCHEMA_VERSION
  ) {
    return "This backup file uses an unsupported schema version.";
  }

  if (!isTimestamp(value.exportedAt)) {
    return "This backup file is missing an export timestamp.";
  }

  if (!Array.isArray(value.resumeFiles)) {
    return "This backup file is missing resume file payloads.";
  }

  if (value.coverLetterFiles === undefined) {
    value.coverLetterFiles = [];
  }

  if (!Array.isArray(value.coverLetterFiles)) {
    return "This backup file contains invalid cover letter file payloads.";
  }

  const coverLetterFiles = value.coverLetterFiles;

  if (!isRecord(value.snapshot)) {
    return "This backup file is missing required tracker data.";
  }

  if (value.snapshot.dataVersion !== undefined &&
    (!Number.isInteger(value.snapshot.dataVersion) ||
      Number(value.snapshot.dataVersion) < 1 ||
      Number(value.snapshot.dataVersion) > TRACKER_DATA_VERSION)) {
    return "This backup file uses an unsupported tracker data version. Update the tracker before restoring.";
  }

  if (value.snapshot.coverLetters === undefined) value.snapshot.coverLetters = [];
  if (value.snapshot.assessments === undefined) value.snapshot.assessments = [];

  if (!isStorageSnapshot(value.snapshot)) {
    return `This backup file is missing or has invalid "${getInvalidSnapshotSection(value.snapshot)}" data.`;
  }

  const resumeIds = new Set<string>();
  const resumeStorageKeys = new Set<string>();
  const uploadedResumeStorageKeys = new Set<string>();
  const coverLetterIds = new Set<string>();
  const coverLetterStorageKeys = new Set<string>();
  const uploadedCoverLetterStorageKeys = new Set<string>();

  if (
    !hasAllowedCollectionSizes(value.snapshot) ||
    value.resumeFiles.length > MAX_BACKUP_RECORDS_PER_COLLECTION ||
    coverLetterFiles.length > MAX_BACKUP_RECORDS_PER_COLLECTION
  ) {
    return "This backup file contains too many records.";
  }

  if (
    !hasUniqueIds(value.snapshot.activities) ||
    !hasUniqueIds(value.snapshot.applications) ||
    !hasUniqueIds(value.snapshot.contacts) ||
    !hasUniqueIds(value.snapshot.interviews) ||
    !hasUniqueIds(value.snapshot.assessments ?? []) ||
    !hasUniqueIds(value.snapshot.resumes) ||
    !hasUniqueIds(value.snapshot.coverLetters)
  ) {
    return "This backup file contains duplicate or blank record IDs.";
  }

  if (
    !isAnalyticsSettings(value.snapshot.analyticsSettings) ||
    !isNotificationState(value.snapshot.notificationState) ||
    !isUserSettings(value.snapshot.settings) ||
    !isTablePreferences(value.snapshot.tablePreferences)
  ) {
    return "This backup file contains invalid tracker settings.";
  }

  for (const [index, resume] of value.snapshot.resumes.entries()) {
    if (!isResumeMetadata(resume)) {
      return `This backup file contains invalid resume metadata (resumes item ${index + 1}).`;
    }

    if (resume.fileSize > MAX_RESUME_FILE_BYTES) {
      return `Resume "${resume.displayName}" exceeds the 10 MiB file limit. See docs/backups.md for legacy recovery.`;
    }

    resumeIds.add(resume.id);

    if (resumeStorageKeys.has(resume.storageKey)) {
      return "This backup file contains duplicate resume storage keys.";
    }

    resumeStorageKeys.add(resume.storageKey);

    if (resume.fileSize > 0) {
      uploadedResumeStorageKeys.add(resume.storageKey);
    }
  }

  for (const [index, coverLetter] of value.snapshot.coverLetters.entries()) {
    if (!isResumeMetadata(coverLetter)) {
      return `This backup file contains invalid cover letter metadata (coverLetters item ${index + 1}).`;
    }

    if (coverLetter.fileSize > MAX_RESUME_FILE_BYTES) {
      return `Cover letter "${coverLetter.displayName}" exceeds the 10 MiB file limit. See docs/backups.md for legacy recovery.`;
    }

    coverLetterIds.add(coverLetter.id);

    if (coverLetterStorageKeys.has(coverLetter.storageKey) || resumeStorageKeys.has(coverLetter.storageKey)) {
      return "This backup file contains duplicate cover letter storage keys.";
    }

    coverLetterStorageKeys.add(coverLetter.storageKey);

    if (coverLetter.fileSize > 0) {
      uploadedCoverLetterStorageKeys.add(coverLetter.storageKey);
    }
  }

  if ([...value.snapshot.resumes, ...value.snapshot.coverLetters]
    .reduce((bytes, document) => bytes + document.fileSize, 0) > MAX_DOCUMENT_LIBRARY_BYTES) {
    return "This backup file exceeds the 100 MiB document library limit.";
  }

  const applicationIds = new Set<string>();

  for (const [index, application] of value.snapshot.applications.entries()) {
    if (!isApplication(application)) {
      return `This backup file contains invalid application data (applications item ${index + 1}).`;
    }

    if (application.resumeId && !resumeIds.has(application.resumeId)) {
      return "This backup file links an application to a missing resume.";
    }

    if (
      application.coverLetterId &&
      !coverLetterIds.has(application.coverLetterId)
    ) {
      return "This backup file links an application to a missing cover letter.";
    }

    applicationIds.add(application.id);
  }

  for (const [index, activity] of value.snapshot.activities.entries()) {
    if (!isActivity(activity)) {
      return `This backup file contains invalid activity data (activities item ${index + 1}).`;
    }

    if (!applicationIds.has(activity.applicationId)) {
      return "This backup file links activity data to a missing application.";
    }
  }

  for (const [index, contact] of value.snapshot.contacts.entries()) {
    if (!isApplicationContact(contact)) {
      return `This backup file contains invalid contact data (contacts item ${index + 1}).`;
    }

    if (!applicationIds.has(contact.applicationId)) {
      return "This backup file links contact data to a missing application.";
    }
  }

  const contactCounts = new Map<string, number>();

  for (const contact of value.snapshot.contacts) {
    contactCounts.set(
      contact.applicationId,
      (contactCounts.get(contact.applicationId) ?? 0) + 1,
    );
  }

  if (
    value.snapshot.applications.some(
      (application) =>
        application.contactsCount !== (contactCounts.get(application.id) ?? 0),
    )
  ) {
    return "This backup file contains inconsistent application contact counts.";
  }

  for (const [index, interview] of value.snapshot.interviews.entries()) {
    if (!isInterview(interview)) {
      return `This backup file contains invalid interview data (interviews item ${index + 1}).`;
    }

    if (!applicationIds.has(interview.applicationId)) {
      return "This backup file links interview data to a missing application.";
    }
  }

  const assessmentNumbers = new Set<string>();
  for (const [index, assessment] of (value.snapshot.assessments ?? []).entries()) {
    if (!isAssessment(assessment))
      return `This backup file contains invalid assessment data (assessments item ${index + 1}).`;
    if (!applicationIds.has(assessment.applicationId))
      return "This backup file links assessment data to a missing application.";
    const key = `${assessment.applicationId}:${assessment.number}`;
    if (assessmentNumbers.has(key))
      return "This backup file contains duplicate assessment numbers.";
    assessmentNumbers.add(key);
    if (
      assessment.legacyInterview &&
      (assessment.legacyInterview.id !== assessment.id ||
        assessment.legacyInterview.applicationId !== assessment.applicationId)
    )
      return "This backup file contains inconsistent converted assessment identity.";
  }

  const resumeFileStorageKeys = new Set<string>();

  for (const resumeFile of value.resumeFiles) {
    if (!isResumeFileBackup(resumeFile)) {
      return "This backup file contains invalid resume file data.";
    }

    if (resumeFileStorageKeys.has(resumeFile.storageKey)) {
      return "This backup file contains duplicate resume file payloads.";
    }

    const resume = value.snapshot.resumes.find(
      (candidate) => candidate.storageKey === resumeFile.storageKey,
    );

    if (!resume) {
      return "This backup file contains an unlinked resume file payload.";
    }

    const contents = validateFileContents ? inspectBase64(resumeFile.dataBase64) : undefined;

    if (
      (validateFileContents && (contents === undefined ||
        contents.size !== resume.fileSize ||
        !hasExpectedResumeSignature(contents.prefix, resume.fileExtension))) ||
      resumeFile.mimeType !== resume.mimeType ||
      resume.fileSize === 0
    ) {
      return "This backup file contains inconsistent resume file data.";
    }

    resumeFileStorageKeys.add(resumeFile.storageKey);
  }

  for (const storageKey of uploadedResumeStorageKeys) {
    if (!resumeFileStorageKeys.has(storageKey)) {
      return "This backup file is missing a stored resume file.";
    }
  }

  const coverLetterFileStorageKeys = new Set<string>();

  for (const coverLetterFile of coverLetterFiles) {
    if (!isResumeFileBackup(coverLetterFile)) {
      return "This backup file contains invalid cover letter file data.";
    }

    if (coverLetterFileStorageKeys.has(coverLetterFile.storageKey)) {
      return "This backup file contains duplicate cover letter file payloads.";
    }

    const coverLetter = value.snapshot.coverLetters.find(
      (candidate) => candidate.storageKey === coverLetterFile.storageKey,
    );

    if (!coverLetter) {
      return "This backup file contains an unlinked cover letter file payload.";
    }

    const contents = validateFileContents ? inspectBase64(coverLetterFile.dataBase64) : undefined;

    if (
      (validateFileContents && (contents === undefined ||
        contents.size !== coverLetter.fileSize ||
        !hasExpectedResumeSignature(contents.prefix, coverLetter.fileExtension))) ||
      coverLetterFile.mimeType !== coverLetter.mimeType ||
      coverLetter.fileSize === 0
    ) {
      return "This backup file contains inconsistent cover letter file data.";
    }

    coverLetterFileStorageKeys.add(coverLetterFile.storageKey);
  }

  for (const storageKey of uploadedCoverLetterStorageKeys) {
    if (!coverLetterFileStorageKeys.has(storageKey)) {
      return "This backup file is missing a stored cover letter file.";
    }
  }

  return null;
}

const SNAPSHOT_SECTIONS: [string, (value: unknown) => boolean][] = [
  ["activities", Array.isArray],
  ["analyticsSettings", isRecord],
  ["applications", Array.isArray],
  ["contacts", Array.isArray],
  ["coverLetters", Array.isArray],
  ["interviews", Array.isArray],
  ["assessments", Array.isArray],
  ["notificationState", isRecord],
  ["resumes", Array.isArray],
  ["settings", isRecord],
  ["tablePreferences", (value) => value === null || isRecord(value)],
];

function getInvalidSnapshotSection(value: Record<string, unknown>) {
  return SNAPSHOT_SECTIONS.find(([name, isValid]) => !isValid(value[name]))?.[0];
}

function isStorageSnapshot(value: unknown): value is StorageSnapshot {
  return isRecord(value) && getInvalidSnapshotSection(value) === undefined;
}

function isApplication(value: unknown): value is Application {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonBlankString(value.id) &&
    typeof value.company === "string" &&
    typeof value.jobTitle === "string" &&
    typeof value.jobDescription === "string" &&
    isOneOf(value.status, [
      "Just Applied",
      "Awaiting Response",
      "Online Assessment",
      "Interviewing",
      "Offered",
      "Accepted",
      "Rejected",
      "Withdrawn",
    ]) &&
    isOneOf(value.workMode, ["remote", "hybrid", "onsite", "unknown"]) &&
    isOneOf(value.jobType, [
      "internship",
      "part-time",
      "full-time",
      "contract",
      "other",
    ]) &&
    isOptionalString(value.source) &&
    isOptionalString(value.location) &&
    isOptionalString(value.applicationUrl) &&
    isOptionalDate(value.dateFound) &&
    isOptionalDate(value.dateApplied) &&
    isOptionalDateOrDateTime(value.deadline) &&
    isOptionalDate(value.roleStartDate) &&
    isOptionalDate(value.roleEndDate) &&
    typeof value.followUpNeeded === "boolean" &&
    isOptionalDate(value.followUpDate) &&
    isOptionalBoolean(value.followUpAutoResetEnabled) &&
    isOptionalNonNegativeInteger(value.followUpPromptDays) &&
    isOptionalNonNegativeInteger(value.interviewRound) &&
    isOptionalOneOf(value.interviewType, [
      "recruiter-screen",
      "hiring-manager-interview",
      "technical-interview",
      "behavioral-interview",
      "take-home-assignment",
      "online-assessment",
      "other",
      "unknown",
      "technical",
      "recruiter",
      "face-to-face",
      "HireVue",
      "HackerRank",
    ]) &&
    isOptionalOneOf(value.interviewMode, [
      "phone",
      "video",
      "onsite",
      "take-home",
      "other",
      "unknown",
    ]) &&
    isOptionalDateTime(value.interviewDateTime) &&
    isOptionalString(value.interviewLocation) &&
    isOptionalString(value.interviewMeetingUrl) &&
    isOptionalString(value.interviewPlatform) &&
    typeof value.interviewProctored === "boolean" &&
    isOptionalDateTime(value.interviewDeadline) &&
    isOptionalOneOf(value.interviewDeadlineEntryMode, [
      "exact",
      "1_day",
      "2_days",
      "3_days",
      "72_hours",
    ]) &&
    isOptionalDateTime(value.interviewDeadlineReceivedAt) &&
    isOptionalDateTime(value.offerDeadline) &&
    isOptionalOneOf(value.deadlineEntryMode, [
      "exact",
      "1_day",
      "2_days",
      "3_days",
      "72_hours",
    ]) &&
    isOptionalString(value.nextAction) &&
    isOneOf(value.priority, ["low", "medium", "high"]) &&
    (value.coverLetterId === undefined || isNonBlankString(value.coverLetterId)) &&
    isOptionalString(value.coverLetterVersion) &&
    isOptionalString(value.salary) &&
    isOptionalString(value.notes) &&
    isNonNegativeInteger(value.contactsCount) &&
    isOptionalString(value.archivedAt) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt) &&
    (value.resumeId === undefined || isNonBlankString(value.resumeId))
  );
}

function isActivity(value: unknown): value is Activity {
  const statuses = [
    "Awaiting Response",
    "Online Assessment",
    "Interviewing",
    "Offered",
    "Accepted",
    "Rejected",
    "Withdrawn",
  ] as const;

  return (
    isRecord(value) &&
    isNonBlankString(value.id) &&
    isNonBlankString(value.applicationId) &&
    isOneOf(value.type, [
      "created",
      "updated",
      "status_changed",
      "archived",
      "restored",
      "contact_created",
      "contact_updated",
      "contact_deleted",
    ]) &&
    typeof value.message === "string" &&
    isOptionalOneOf(value.statusFrom, statuses) &&
    isOptionalOneOf(value.statusTo, statuses) &&
    isTimestamp(value.createdAt)
  );
}

function isApplicationContact(value: unknown): value is ApplicationContact {
  return (
    isRecord(value) &&
    isNonBlankString(value.id) &&
    isNonBlankString(value.applicationId) &&
    isNonBlankString(value.name) &&
    isOptionalString(value.role) &&
    isOptionalString(value.email) &&
    isOptionalString(value.phone) &&
    isOptionalString(value.linkedInUrl) &&
    isOptionalString(value.notes) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

function isAssessment(value: unknown): value is Assessment {
  return (
    isRecord(value) &&
    isNonBlankString(value.id) &&
    isNonBlankString(value.applicationId) &&
    Number.isInteger(value.number) &&
    (value.number as number) > 0 &&
    isOneOf(value.type, ASSESSMENT_TYPES) &&
    isOneOf(value.progress, ASSESSMENT_PROGRESS) &&
    isOneOf(value.result, ASSESSMENT_RESULTS) &&
    isOneOf(value.proctored, ["yes", "no", "unknown"]) &&
    [value.name, value.platform, value.link, value.score, value.notes].every(
      isOptionalString,
    ) &&
    [
      value.receivedAt,
      value.deadline,
      value.scheduledStart,
      value.submittedAt,
    ].every(isOptionalDateTime) &&
    (value.timeLimitMinutes === undefined ||
      (typeof value.timeLimitMinutes === "number" &&
        Number.isFinite(value.timeLimitMinutes) &&
        value.timeLimitMinutes > 0)) &&
    isOptionalNonNegativeInteger(value.originalInterviewRound) &&
    (value.legacyInterview === undefined ||
      isInterview(value.legacyInterview)) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

function isInterview(value: unknown): value is Interview {
  return (
    isRecord(value) &&
    isNonBlankString(value.id) &&
    isNonBlankString(value.applicationId) &&
    isOneOf(value.type, [
      "recruiter-screen",
      "hiring-manager-interview",
      "technical-interview",
      "behavioral-interview",
      "take-home-assignment",
      "online-assessment",
      "other",
      "unknown",
      "technical",
      "recruiter",
      "face-to-face",
      "HireVue",
      "HackerRank",
    ]) &&
    isOneOf(value.mode, [
      "phone",
      "video",
      "onsite",
      "take-home",
      "other",
      "unknown",
    ]) &&
    isOptionalDateTime(value.dateTime) &&
    isOptionalNonNegativeInteger(value.round) &&
    isOptionalString(value.location) &&
    isOptionalString(value.meetingUrl) &&
    isOptionalString(value.platform) &&
    typeof value.proctored === "boolean" &&
    isOptionalDateTime(value.deadline) &&
    isOptionalOneOf(value.deadlineEntryMode, [
      "exact",
      "1_day",
      "2_days",
      "3_days",
      "72_hours",
    ]) &&
    isOptionalDateTime(value.deadlineReceivedAt) &&
    isOptionalString(value.notes) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

function isResumeMetadata(value: unknown): value is ResumeMetadata {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonBlankString(value.id) &&
    typeof value.displayName === "string" &&
    typeof value.originalFileName === "string" &&
    typeof value.downloadFileName === "string" &&
    (value.fileExtension === "pdf" || value.fileExtension === "docx") &&
    value.mimeType ===
      (value.fileExtension === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document") &&
    typeof value.fileSize === "number" &&
    Number.isInteger(value.fileSize) &&
    value.fileSize >= 0 &&
    isNonBlankString(value.storageKey) &&
    isNonBlankString(value.contentHash) &&
    isOptionalString(value.versionLabel) &&
    isOptionalString(value.notes) &&
    isTimestamp(value.uploadedAt) &&
    isTimestamp(value.updatedAt) &&
    (value.lastUsedAt === undefined || isTimestamp(value.lastUsedAt))
  );
}

function isResumeFileBackup(value: unknown): value is ResumeFileBackup {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.storageKey === "string" &&
    value.storageKey.trim().length > 0 &&
    typeof value.mimeType === "string" &&
    value.mimeType.trim().length > 0 &&
    typeof value.dataBase64 === "string"
  );
}

function isAnalyticsSettings(value: unknown) {
  return (
    isRecord(value) &&
    typeof value.enabled === "boolean" &&
    isOneOf(value.defaultTimeGrouping, ["daily", "weekly", "monthly"]) &&
    isStringArray(value.visibleCharts) &&
    typeof value.includeArchived === "boolean"
  );
}

function isNotificationState(value: unknown) {
  return (
    isRecord(value) &&
    isStringArray(value.dismissedNotificationIds) &&
    (value.lastOpenedAt === undefined || isTimestamp(value.lastOpenedAt))
  );
}

function isUserSettings(value: unknown) {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.defaultFollowUpPromptDays) &&
    isOneOf(value.contactsDisplayMode, ["side_panel", "modal"]) &&
    isOneOf(value.navigationDisplayMode, ["side", "top"]) &&
    isOneOf(value.addJobFormLayout, ["long_form", "stepped"]) &&
    isOneOf(value.addJobPresentation, ["modal", "page"]) &&
    isStringArray(value.visibleApplicationColumns) &&
    typeof value.enableDraggableColumnWidths === "boolean" &&
    typeof value.rememberTableState === "boolean" &&
    typeof value.enableDeleteActiveApplications === "boolean" &&
    typeof value.enableNotificationBell === "boolean" &&
    typeof value.enableGroupedNotifications === "boolean" &&
    typeof value.includeUpcomingInterviewsInAttention === "boolean" &&
    isNonNegativeInteger(value.dueSoonDays) &&
    typeof value.betaAnalyticsEnabled === "boolean" &&
    // Optional so backups exported before the quick location setting still import.
    (value.enableQuickLocation === undefined ||
      typeof value.enableQuickLocation === "boolean") &&
    (value.quickLocation === undefined ||
      typeof value.quickLocation === "string") &&
    // Optional so backups exported before the time zone setting still import.
    (value.timeZone === undefined || typeof value.timeZone === "string") &&
    // Optional so backups exported before the full job titles setting still import.
    (value.showFullJobTitles === undefined ||
      typeof value.showFullJobTitles === "boolean")
  );
}

function isTablePreferences(value: unknown) {
  if (value === null) {
    return true;
  }

  if (
    !isRecord(value) ||
    !isRecord(value.columnWidths) ||
    !isRecord(value.filters) ||
    !isRecord(value.sort)
  ) {
    return false;
  }

  return (
    Object.values(value.columnWidths).every(
      (width) => typeof width === "number" && Number.isFinite(width) && width >= 0,
    ) &&
    // Status is a list of statuses since #319; older backups hold one string.
    Object.values(value.filters).every((filter) => typeof filter === "string" || isStringArray(filter)) &&
    typeof value.needsAttentionOnly === "boolean" &&
    (value.includeArchived === undefined ||
      typeof value.includeArchived === "boolean") &&
    typeof value.searchQuery === "string" &&
    typeof value.sort.column === "string" &&
    isOneOf(value.sort.direction, ["ascending", "descending"]) &&
    isStringArray(value.visibleApplicationColumns)
  );
}

function hasAllowedCollectionSizes(snapshot: StorageSnapshot) {
  return [
    snapshot.activities,
    snapshot.applications,
    snapshot.contacts,
    snapshot.coverLetters,
    snapshot.interviews,
    snapshot.assessments ?? [],
    snapshot.resumes,
  ].every((collection) => collection.length <= MAX_BACKUP_RECORDS_PER_COLLECTION);
}

function hasUniqueIds(values: unknown[]) {
  const ids = new Set<string>();

  for (const value of values) {
    if (!isRecord(value) || !isNonBlankString(value.id) || ids.has(value.id)) {
      return false;
    }

    ids.add(value.id);
  }

  return true;
}

function hasExpectedResumeSignature(
  decodedFile: string,
  extension: ResumeMetadata["fileExtension"],
) {
  const expected = extension === "pdf" ? "%PDF-" : "PK\u0003\u0004";
  return decodedFile.startsWith(expected);
}

function compactBase64(value: string) {
  return /[\t\n\f\r ]/.test(value) ? value.replace(/[\t\n\f\r ]/g, "") : value;
}

function inspectBase64(value: string) {
  const encoded = compactBase64(value);
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const length = encoded.length - padding;
  if (length % 4 === 1 || (padding && encoded.length % 4 !== 0) ||
    /[^A-Za-z0-9+/]/.test(encoded.slice(0, length))) return undefined;
  // Validate every character and the decoded length, but decode only the
  // signature. Restore decodes the actual bytes later, once, in bounded chunks.
  return { size: Math.floor(length * 3 / 4), prefix: atob(encoded.slice(0, Math.min(length, 8))) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === "boolean";
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isOptionalNonNegativeInteger(
  value: unknown,
): value is number | undefined {
  return value === undefined || isNonNegativeInteger(value);
}

function isTimestamp(value: unknown): value is string {
  return isDateTime(value);
}

function isOptionalDate(value: unknown): value is string | undefined {
  return value === undefined || isDate(value);
}

function isOptionalDateTime(value: unknown): value is string | undefined {
  return value === undefined || isDateTime(value);
}

function isOptionalDateOrDateTime(
  value: unknown,
): value is string | undefined {
  return value === undefined || isDate(value) || isDateTime(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  return Boolean(match && hasValidDateParts(match));
}

function isDateTime(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.exec(
    value,
  );

  if (!match || !hasValidDateParts(match)) {
    return false;
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? 0);

  return (
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59 &&
    !Number.isNaN(Date.parse(value))
  );
}

function hasValidDateParts(match: RegExpExecArray) {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function isOneOf<const T extends string>(
  value: unknown,
  allowedValues: readonly T[],
): value is T {
  return typeof value === "string" && allowedValues.includes(value as T);
}

function isOptionalOneOf<const T extends string>(
  value: unknown,
  allowedValues: readonly T[],
): value is T | undefined {
  return value === undefined || isOneOf(value, allowedValues);
}

function toCsvRow(fields: Array<string | undefined>) {
  return fields
    .map((field) => {
      const raw = field ?? "";
      // Spreadsheet-view CSV: a quoted leading tab prevents formula execution
      // in Excel. JSON backup remains the lossless, programmatic format.
      const dangerous = /^[\s\u200B\uFEFF]*[=+\-@＝＋－＠]/u.test(raw) || /^[\t\r\n]/.test(raw);
      const value = dangerous ? `\t${raw}` : raw;

      return dangerous || /[",\n\r]/.test(value)
        ? `"${value.replace(/"/g, '""')}"`
        : value;
    })
    .join(",");
}
