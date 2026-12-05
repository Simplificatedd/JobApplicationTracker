import { describe, expect, it } from "vitest";
import type { StorageSnapshot } from "../storage/StorageAdapter";
import type { Application } from "../types/application";
import {
  DEFAULT_ANALYTICS_SETTINGS,
  DEFAULT_NOTIFICATION_STATE,
  DEFAULT_USER_SETTINGS,
} from "./domain";
import {
  BACKUP_SCHEMA_VERSION,
  createApplicationsCsv,
  getBackupImportPreview,
  getBackupImportWarning,
  MAX_BACKUP_FILE_BYTES,
  parseBackupFile,
} from "./backups";
import { MAX_RESUME_FILE_BYTES } from "./resumeFiles";
import { DEFAULT_APPLICATION_FILTERS, DEFAULT_SORT_STATE } from "../features/applications/applicationFilters";

const timestamp = "2026-09-21T00:00:00.000Z";

function createApplication(overrides: Partial<Application> = {}): Application {
  return {
    id: "app-1",
    company: "Example Company",
    jobTitle: "Product Intern",
    jobDescription: "",
    status: "Awaiting Response",
    workMode: "unknown",
    jobType: "internship",
    followUpNeeded: false,
    interviewProctored: false,
    deadlineEntryMode: "exact",
    priority: "medium",
    contactsCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function createSnapshot(
  overrides: Partial<StorageSnapshot> = {},
): StorageSnapshot {
  return {
    activities: [],
    analyticsSettings: DEFAULT_ANALYTICS_SETTINGS,
    applications: [],
    contacts: [],
    coverLetters: [],
    interviews: [],
    notificationState: DEFAULT_NOTIFICATION_STATE,
    resumes: [],
    settings: DEFAULT_USER_SETTINGS,
    tablePreferences: null,
    ...overrides,
  };
}

function createBackupFile(
  snapshot: unknown,
  resumeFiles: unknown[] = [],
  coverLetterFiles?: unknown[],
  schemaVersion = BACKUP_SCHEMA_VERSION,
) {
  return new File(
    [
      JSON.stringify({
        exportedAt: timestamp,
        ...(coverLetterFiles === undefined ? {} : { coverLetterFiles }),
        resumeFiles,
        schemaVersion,
        snapshot,
      }),
    ],
    "tracker-backup.json",
    { type: "application/json" },
  );
}

describe("createApplicationsCsv", () => {
  it("exports the current interview deadline instead of the legacy deadline", async () => {
    const csv = await createApplicationsCsv({
      applications: [
        createApplication({
          deadline: "2026-09-25T12:00",
          interviewDeadline: "2026-09-26T12:00",
          offerDeadline: "2026-09-27T12:00",
        }),
      ],
      resumes: [],
    }).text();

    expect(csv).toContain("interview_deadline");
    expect(csv).toContain("offer_deadline");
    expect(csv).toContain("2026-09-26T12:00");
    expect(csv).toContain("2026-09-27T12:00");
    expect(csv).not.toContain("2026-09-25T12:00");
  });

  it("exports follow-up requirement and auto-reset settings separately", async () => {
    const csv = await createApplicationsCsv({
      applications: [
        createApplication({
          followUpAutoResetEnabled: true,
          followUpDate: "2026-10-08",
          followUpNeeded: true,
          followUpPromptDays: 7,
        }),
      ],
      resumes: [],
    }).text();

    expect(csv).toContain("follow_up_requirement");
    expect(csv).toContain("follow_up_auto_reset");
    expect(csv).toContain("follow_up_prompt_days");
    expect(csv).toContain("compulsory,2026-10-08,yes,7");
  });

  it("marks archived applications and exports the fields shown in the app (#348)", async () => {
    const csv = await createApplicationsCsv({
      applications: [
        createApplication({
          archivedAt: timestamp,
          contactsCount: 2,
          jobDescription: "=SUM(A1)",
          priority: "high",
          roleEndDate: "2027-08-31",
          roleStartDate: "2027-06-01",
          salary: "3000/month",
          workMode: "hybrid",
        }),
        createApplication({ id: "app-2" }),
      ],
      resumes: [],
    }).text();
    const [header, archived, active] = csv.split("\n");

    expect(header).toMatch(/,archived,work_mode,priority,salary,role_start_date,role_end_date,contacts_count,job_description$/);
    expect(archived).toMatch(/,yes,hybrid,high,3000\/month,2027-06-01,2027-08-31,2,"\t=SUM\(A1\)"$/);
    expect(active).toMatch(/,no,unknown,medium,,,,0,$/);
  });

  it("starts with a UTF-8 byte order mark (#356)", async () => {
    const bytes = new Uint8Array(await createApplicationsCsv({ applications: [createApplication({ company: "Zürich AG" })], resumes: [] }).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
});

describe("parseBackupFile", () => {
  it("accepts existing backups with a saved search in table preferences", async () => {
    const tablePreferences = {
      columnWidths: { jobTitle: 320 },
      filters: DEFAULT_APPLICATION_FILTERS,
      needsAttentionOnly: true,
      searchQuery: "legacy search",
      sort: DEFAULT_SORT_STATE,
      visibleApplicationColumns: DEFAULT_USER_SETTINGS.visibleApplicationColumns,
    };
    const backup = await parseBackupFile(createBackupFile(createSnapshot({ tablePreferences })));
    expect(backup.snapshot.tablePreferences).toEqual(tablePreferences);
  });

  it("accepts a saved status filter as a list, and as the single status older backups hold (#319)", async () => {
    for (const filters of [{ ...DEFAULT_APPLICATION_FILTERS, statuses: ["Offered", "Rejected"] }, { ...DEFAULT_APPLICATION_FILTERS, status: "Offered" }]) {
      const tablePreferences = {
        columnWidths: {},
        filters,
        needsAttentionOnly: false,
        searchQuery: "",
        sort: DEFAULT_SORT_STATE,
        visibleApplicationColumns: DEFAULT_USER_SETTINGS.visibleApplicationColumns,
      };
      const backup = await parseBackupFile(createBackupFile(createSnapshot({ tablePreferences } as never)));
      expect(backup.snapshot.tablePreferences).toEqual(tablePreferences);
    }
  });

  it("accepts a remembered Active/Total choice and rejects a non-boolean one", async () => {
    const tablePreferences = {
      columnWidths: {},
      filters: DEFAULT_APPLICATION_FILTERS,
      includeArchived: true,
      needsAttentionOnly: false,
      searchQuery: "",
      sort: DEFAULT_SORT_STATE,
      visibleApplicationColumns: DEFAULT_USER_SETTINGS.visibleApplicationColumns,
    };
    const backup = await parseBackupFile(createBackupFile(createSnapshot({ tablePreferences })));
    expect(backup.snapshot.tablePreferences).toEqual(tablePreferences);

    const invalid = { ...tablePreferences, includeArchived: "yes" };
    await expect(
      parseBackupFile(createBackupFile(createSnapshot({ tablePreferences: invalid as never }))),
    ).rejects.toThrow();
  });

  it("accepts a valid empty backup", async () => {
    await expect(parseBackupFile(createBackupFile(createSnapshot()))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("accepts legacy applications without a follow-up auto-reset flag", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication()],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({
        snapshot: {
          applications: [{ id: "app-1" }],
        },
      });
  });

  it("materializes legacy derived follow-up dates during backup import", async () => {
    const snapshot = createSnapshot({
      applications: [
        createApplication({
          dateApplied: "2026-09-24",
          followUpNeeded: true,
        }),
      ],
      settings: {
        ...DEFAULT_USER_SETTINGS,
        defaultFollowUpPromptDays: 3,
      },
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({
        snapshot: {
          applications: [
            {
              followUpAutoResetEnabled: false,
              followUpDate: "2026-09-27",
              followUpNeeded: true,
            },
          ],
        },
      });
  });

  it("says which file, section or record is wrong (#357)", async () => {
    await expect(parseBackupFile(new File(['{"hello":1}'], "notes.json"))).rejects.toThrow("not a tracker backup");
    await expect(parseBackupFile(createBackupFile({ ...createSnapshot(), contacts: undefined }))).rejects.toThrow('invalid "contacts" data');
    const broken = { ...createApplication({ id: "app-2" }), priority: 5 } as unknown as Application;
    await expect(parseBackupFile(createBackupFile(createSnapshot({ applications: [createApplication(), broken] })))).rejects.toThrow("(applications item 2)");
  });

  it("rejects invalid follow-up auto-reset flags", async () => {
    const application = {
      ...createApplication(),
      followUpAutoResetEnabled: "yes",
    } as unknown as Application;
    const snapshot = createSnapshot({ applications: [application] });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid application data",
    );
  });

  it("migrates the legacy Just Applied status", async () => {
    const application = {
      ...createApplication(),
      status: "Just Applied",
    } as unknown as Application;
    const snapshot = createSnapshot({ applications: [application] });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({
        snapshot: {
          applications: [{ status: "Awaiting Response" }],
        },
      });
  });

  it("migrates legacy backup Offered records without changing new ones", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication({ status: "Offered" })],
    });

    await expect(
      parseBackupFile(createBackupFile(snapshot, [], undefined, 1)),
    ).resolves.toMatchObject({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      snapshot: {
        applications: [{ status: "Accepted" }],
      },
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({
        snapshot: {
          applications: [{ status: "Offered" }],
        },
      });
  });

  it("accepts structured status transition activities", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication()],
      activities: [
        {
          id: "activity-status",
          applicationId: "app-1",
          type: "status_changed",
          message: "Status changed to Interviewing.",
          statusFrom: "Awaiting Response",
          statusTo: "Interviewing",
          createdAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({
        snapshot: {
          activities: [
            {
              statusFrom: "Awaiting Response",
              statusTo: "Interviewing",
            },
          ],
        },
      });
  });

  it("rejects oversized backups before parsing", async () => {
    const file = createBackupFile(createSnapshot());
    Object.defineProperty(file, "size", { value: MAX_BACKUP_FILE_BYTES + 1 });

    await expect(parseBackupFile(file)).rejects.toThrow("140 MiB or smaller");
  });

  it("rejects duplicate record IDs", async () => {
    const snapshot = createSnapshot({
      activities: [
        {
          id: "duplicate",
          applicationId: "app-1",
          type: "created",
          message: "Created",
          createdAt: timestamp,
        },
        {
          id: "duplicate",
          applicationId: "app-1",
          type: "updated",
          message: "Updated",
          createdAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "duplicate or blank record IDs",
    );
  });

  it("rejects the removed application deletion activity type", async () => {
    const snapshot = {
      ...createSnapshot(),
      activities: [
        {
          id: "activity-1",
          applicationId: "app-1",
          type: "deleted",
          message: "Deleted application.",
          createdAt: timestamp,
        },
      ],
      applications: [createApplication()],
    };

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid activity data",
    );
  });

  it("rejects records linked to missing applications", async () => {
    const snapshot = createSnapshot({
      contacts: [
        {
          id: "contact-1",
          applicationId: "missing-app",
          name: "Recruiter",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "contact data to a missing application",
    );
  });

  it("rejects impossible calendar dates in application data", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication({ dateApplied: "2026-02-31" })],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid application data",
    );
  });

  it("accepts date-only and exact date/time deadlines", async () => {
    const snapshot = createSnapshot({
      applications: [
        createApplication({ deadline: "2026-09-30T23:59" }),
        createApplication({
          id: "app-2",
          deadline: "2026-10-01",
        }),
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("accepts an offer deadline", async () => {
    const snapshot = createSnapshot({
      applications: [
        createApplication({
          offerDeadline: "2026-10-03T17:00",
          status: "Offered",
        }),
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("rejects a malformed offer deadline", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication({ offerDeadline: "next Friday" })],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid application data",
    );
  });

  it("rejects malformed interview date-times", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication()],
      interviews: [
        {
          id: "interview-1",
          applicationId: "app-1",
          type: "technical",
          mode: "video",
          dateTime: "not-a-date",
          proctored: false,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid interview data",
    );
  });

  it("accepts the planned interview type and unknown mode options", async () => {
    const snapshot = createSnapshot({
      applications: [
        createApplication({
          interviewMode: "unknown",
          interviewType: "recruiter",
        }),
      ],
      interviews: [
        {
          id: "interview-1",
          applicationId: "app-1",
          type: "HackerRank",
          mode: "unknown",
          proctored: true,
          deadline: "2026-09-24T23:59",
          deadlineEntryMode: "2_days",
          deadlineReceivedAt: "2026-09-22T23:59",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("accepts canonical stage types", async () => {
    const snapshot = createSnapshot({
      applications: [
        createApplication({
          interviewMode: "video",
          interviewType: "behavioral-interview",
        }),
      ],
      interviews: [
        {
          id: "interview-1",
          applicationId: "app-1",
          type: "online-assessment",
          mode: "take-home",
          platform: "CodeSignal",
          proctored: true,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("rejects application contact counts that disagree with contact records", async () => {
    const snapshot = createSnapshot({
      applications: [createApplication({ contactsCount: 1 })],
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "inconsistent application contact counts",
    );
  });

  it("accepts settings exported before the quick location option", async () => {
    const settings: Partial<typeof DEFAULT_USER_SETTINGS> = {
      ...DEFAULT_USER_SETTINGS,
    };
    delete settings.enableQuickLocation;
    delete settings.quickLocation;
    const snapshot = { ...createSnapshot(), settings };

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("accepts settings exported before the full job titles option", async () => {
    const settings: Partial<typeof DEFAULT_USER_SETTINGS> = {
      ...DEFAULT_USER_SETTINGS,
    };
    delete settings.showFullJobTitles;
    const snapshot = { ...createSnapshot(), settings };

    await expect(parseBackupFile(createBackupFile(snapshot))).resolves
      .toMatchObject({ schemaVersion: BACKUP_SCHEMA_VERSION });
  });

  it("rejects a malformed full job titles setting", async () => {
    const snapshot = createSnapshot({
      settings: {
        ...DEFAULT_USER_SETTINGS,
        showFullJobTitles: "yes" as unknown as boolean,
      },
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid tracker settings",
    );
  });

  it("rejects malformed quick location settings", async () => {
    const snapshot = createSnapshot({
      settings: {
        ...DEFAULT_USER_SETTINGS,
        quickLocation: 42 as unknown as string,
      },
    });

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid tracker settings",
    );
  });

  it("rejects incomplete settings", async () => {
    const snapshot = { ...createSnapshot(), settings: {} };

    await expect(parseBackupFile(createBackupFile(snapshot))).rejects.toThrow(
      "invalid tracker settings",
    );
  });

  it("rejects resume payloads that disagree with their metadata", async () => {
    const snapshot = createSnapshot({
      resumes: [
        {
          id: "resume-1",
          displayName: "Resume",
          originalFileName: "resume.pdf",
          downloadFileName: "resume.pdf",
          fileExtension: "pdf",
          mimeType: "application/pdf",
          fileSize: 100,
          storageKey: "resume-file-1",
          contentHash: "hash",
          uploadedAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });
    const resumeFiles = [
      {
        dataBase64: btoa("%PDF-1"),
        mimeType: "application/pdf",
        storageKey: "resume-file-1",
      },
    ];

    await expect(
      parseBackupFile(createBackupFile(snapshot, resumeFiles)),
    ).rejects.toThrow("inconsistent resume file data");
  });

  it("rejects legacy resume files above the upload limit during preview", async () => {
    const legacyPdf = `%PDF-${"a".repeat(MAX_RESUME_FILE_BYTES - 4)}`;
    const snapshot = createSnapshot({
      resumes: [
        {
          id: "resume-legacy",
          displayName: "Legacy resume",
          originalFileName: "legacy.pdf",
          downloadFileName: "legacy.pdf",
          fileExtension: "pdf",
          mimeType: "application/pdf",
          fileSize: legacyPdf.length,
          storageKey: "resume-file-legacy",
          contentHash: "legacy-hash",
          uploadedAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(
      parseBackupFile(
        createBackupFile(snapshot, [
          {
            dataBase64: btoa(legacyPdf),
            mimeType: "application/pdf",
            storageKey: "resume-file-legacy",
          },
        ]),
      ),
    ).rejects.toThrow("10 MiB file limit");
  });

  it("validates and restores cover letter metadata and files", async () => {
    const coverLetterPdf = "%PDF-cover-letter";
    const snapshot = createSnapshot({
      applications: [createApplication({ coverLetterId: "cover-letter-1" })],
      coverLetters: [
        {
          id: "cover-letter-1",
          displayName: "Acme cover letter",
          originalFileName: "cover-letter.pdf",
          downloadFileName: "cover-letter.pdf",
          fileExtension: "pdf",
          mimeType: "application/pdf",
          fileSize: coverLetterPdf.length,
          storageKey: "cover-letter-file-1",
          contentHash: "cover-letter-hash",
          uploadedAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });

    await expect(
      parseBackupFile(
        createBackupFile(snapshot, [], [
          {
            dataBase64: btoa(coverLetterPdf),
            mimeType: "application/pdf",
            storageKey: "cover-letter-file-1",
          },
        ]),
      ),
    ).resolves.toMatchObject({
      coverLetterFiles: [{ storageKey: "cover-letter-file-1" }],
      snapshot: { coverLetters: [{ id: "cover-letter-1" }] },
    });
  });
});

describe("backup import comparison (#349)", () => {
  const counts = (applications: number) => getBackupImportPreview(createSnapshot({
    applications: Array.from({ length: applications }, (_, index) => createApplication({ id: `app-${index}` })),
  }));

  it("warns when the backup is empty or much smaller than current data", () => {
    expect(getBackupImportWarning({ current: counts(4), incoming: counts(0) })).toBe("This backup has no applications.");
    expect(getBackupImportWarning({ current: counts(4), incoming: counts(1) })).toContain("(4 → 1)");
    expect(getBackupImportWarning({ current: counts(4), incoming: counts(2) })).toBeNull();
    expect(getBackupImportWarning({ current: counts(0), incoming: counts(0) })).toBeNull();
  });
});
