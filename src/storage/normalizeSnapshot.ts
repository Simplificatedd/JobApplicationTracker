import { normalizeApplicationStatus } from "../lib/domain";
import { migrateStageSnapshot } from "../lib/assessments";
import { migrateLegacyFollowUpSchedule } from "../lib/followUps";
import { normalizeStatusActivities } from "../lib/statusHistory";
import { withLocalOffset } from "../lib/dateTime";
import { TRACKER_DATA_VERSION, type StorageSnapshot } from "./StorageAdapter";

export function normalizeSnapshot(snapshot: StorageSnapshot): StorageSnapshot {
  if ((snapshot.dataVersion ?? 1) > TRACKER_DATA_VERSION)
    throw new Error(
      "This workspace uses a newer data format. Update the tracker before opening it.",
    );
  const hasLegacyOfferSemantics = (snapshot.dataVersion ?? 1) < 2;
  const defaultFollowUpPromptDays = snapshot.settings.defaultFollowUpPromptDays;

  const migrated = migrateStageSnapshot({
    ...snapshot,
    activities: normalizeStatusActivities(
      snapshot.activities,
      hasLegacyOfferSemantics,
    ),
    dataVersion: TRACKER_DATA_VERSION,
    applications: snapshot.applications.map((application) => {
      const migratedApplication = migrateLegacyFollowUpSchedule(
        application,
        defaultFollowUpPromptDays,
      );

      return {
        ...migratedApplication,
        status:
          hasLegacyOfferSemantics && application.status === "Offered"
            ? "Accepted"
            : normalizeApplicationStatus(application.status),
      };
    }),
    coverLetters: snapshot.coverLetters ?? [],
  });

  // A time saved without a zone was typed on this device: give it this
  // device's offset (#401). Old data gets it on the first load after the
  // update, which saves it; after that only new entries need it.
  return {
    ...migrated,
    applications: migrated.applications.map((application) =>
      withOffsets(application, ["interviewDateTime", "interviewDeadline", "interviewDeadlineReceivedAt", "offerDeadline", "deadline"]),
    ),
    interviews: migrated.interviews.map((interview) =>
      withOffsets(interview, ["dateTime", "deadline", "deadlineReceivedAt"]),
    ),
    ...(migrated.assessments && {
      assessments: migrated.assessments.map((assessment) =>
        withOffsets(assessment, ["receivedAt", "deadline", "scheduledStart", "submittedAt"]),
      ),
    }),
  };
}

function withOffsets<Item extends object>(item: Item, fields: ReadonlyArray<keyof Item & string>): Item {
  const next = { ...item } as Record<string, unknown>;
  for (const field of fields) {
    if (typeof next[field] === "string") next[field] = withLocalOffset(next[field]);
  }
  return next as Item;
}
