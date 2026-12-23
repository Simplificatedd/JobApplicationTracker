import {
  DEFAULT_ANALYTICS_SETTINGS,
  DEFAULT_NOTIFICATION_STATE,
  DEFAULT_USER_SETTINGS,
  normalizeUserSettings,
} from "../lib/domain";
import {
  applyAssessmentUpdates,
  assertEquivalentInterviewSource,
  getNextAssessmentNumber,
} from "../lib/assessments";
import { dropRescheduledDismissals } from "../lib/reminders";
import { serializeCloudSnapshot } from "./snapshotSize";
import { normalizeSnapshot } from "./normalizeSnapshot";
import { validateRestoreFiles, remapRestoreFiles } from "./restoreFiles";
import type { AnalyticsSettings } from "../types/analytics";
import type {
  Activity,
  Application,
  Assessment,
  ApplicationContact,
  CoverLetterMetadata,
  Interview,
  ResumeMetadata,
} from "../types/application";
import type { NotificationState, UserSettings } from "../types/settings";
import type { TablePreferences } from "../types/tablePreferences";
import {
  cloudApiClient,
  CloudApiError,
  CloudRevisionConflictError,
  isCloudStateEnvelope,
  type CloudAccount,
  type CloudApiClient,
  type CloudStateEnvelope,
} from "./cloudApi";
import {
  createIndexedDbStorageAdapter,
  indexedDbStorageAdapter,
  TRACKER_DB_NAME,
} from "./indexedDbAdapter";
import {
  type ResumeBlobRecord,
  type StorageAdapter,
  type StorageMutation,
  type StorageSnapshot,
} from "./StorageAdapter";

import {
  equalStoredValue,
  mergeChangedFields,
  rebaseStorageMutation,
  StorageConflictError,
} from "./mutationRebase";

const MAX_CONFLICT_RETRIES = 3;

export function applyStorageMutation(
  snapshot: StorageSnapshot,
  mutation: StorageMutation,
  baseSnapshot: StorageSnapshot = snapshot,
): StorageSnapshot {
  // A conversion must still refer to the source the user actually saw. Guard both
  // race directions before deleting the interview or overwriting an existing assessment.
  for (const write of mutation.interviews ?? []) {
    const converted = snapshot.assessments?.find((item) => item.id === write.id);
    if (converted) assertEquivalentInterviewSource(write, converted.legacyInterview);
  }
  const repeatedConversions = new Set<string>();
  for (const write of mutation.assessments ?? []) {
    if (
      !write.legacyInterview ||
      !mutation.deleteInterviewIds?.includes(write.id)
    )
      continue;
    const source = snapshot.interviews.find((item) => item.id === write.id);
    if (source) {
      assertEquivalentInterviewSource(source, write.legacyInterview);
    } else {
      const existing = snapshot.assessments?.find((item) => item.id === write.id);
      if (!existing)
        throw new Error(
          "Interview was removed in another session. Refresh the tracker before converting.",
        );
      assertEquivalentInterviewSource(
        write.legacyInterview,
        existing.legacyInterview,
      );
      repeatedConversions.add(write.id);
    }
  }
  mutation = rebaseStorageMutation(snapshot, mutation, baseSnapshot);
  const next: StorageSnapshot = {
    ...snapshot,
    activities: upsertRecords(snapshot.activities, mutation.activities),
    applications: upsertRecords(
      snapshot.applications,
      mutation.applications?.map((write) => {
        if (
          !mutation.assessments?.length &&
          !mutation.assessmentUpdates?.length &&
          !mutation.deleteAssessmentIds?.length
        )
          return write;
        // Assessment actions update activity timestamps, never overwrite a concurrently
        // changed archive state or other application metadata. The one exception is
        // the status move when an assessment is created (#228): the rebase above
        // already kept a status changed elsewhere or rejected the conflict. Edits,
        // deletes and conversions never write the status.
        const current = snapshot.applications.find(
          (item) => item.id === write.id,
        );
        if (!current)
          throw new Error(
            "The assessment’s application no longer exists. Refresh the tracker.",
          );
        // Archived applications never change status automatically (#228).
        if (mutation.creates?.assessments?.length && current.archivedAt && write.status !== current.status)
          throw new StorageConflictError("The application was archived in another session.");
        return {
          ...current,
          status: mutation.creates?.assessments?.length ? write.status : current.status,
          updatedAt: write.updatedAt,
        };
      }),
    ),
    contacts: removeRecords(
      upsertRecords(snapshot.contacts, mutation.contacts),
      mutation.deleteContactIds,
    ),
    coverLetters: removeRecords(
      upsertRecords(snapshot.coverLetters ?? [], mutation.coverLetters),
      mutation.deleteCoverLetterIds,
    ),
    assessments: removeRecords(
      applyAssessmentUpdates(
        mergeAssessmentWrites(
          snapshot.assessments ?? [],
          mutation.assessments?.filter(
            (item) => !repeatedConversions.has(item.id),
          ),
        ),
        mutation.assessmentUpdates,
      ),
      mutation.deleteAssessmentIds,
    ),
    interviews: removeRecords(
      upsertRecords(snapshot.interviews, mutation.interviews),
      mutation.deleteInterviewIds,
    ),
    resumes: removeRecords(
      upsertRecords(snapshot.resumes, mutation.resumes),
      mutation.deleteResumeIds,
    ),
  };
  next.notificationState = {
    ...snapshot.notificationState,
    dismissedNotificationIds: dropRescheduledDismissals(
      snapshot.notificationState.dismissedNotificationIds, snapshot, next,
    ),
  };
  const parents = new Set(next.applications.map((item) => item.id));
  const childWrites = [
    ...(mutation.activities ?? []), ...(mutation.contacts ?? []),
    ...(mutation.interviews ?? []), ...(mutation.assessments ?? []),
    ...(mutation.assessmentUpdates ?? []).flatMap((patch) =>
      next.assessments?.filter((item) => item.id === patch.id) ?? []),
  ];
  for (const child of childWrites) {
    if (!parents.has(child.applicationId)) {
      throw new StorageConflictError("The record's application was removed in another session.");
    }
  }
  const deletedResumes = new Set(mutation.deleteResumeIds);
  const deletedLetters = new Set(mutation.deleteCoverLetterIds);
  const contactCounts = new Map<string, number>();
  for (const contact of next.contacts) {
    contactCounts.set(contact.applicationId, (contactCounts.get(contact.applicationId) ?? 0) + 1);
  }
  next.applications = next.applications.map((item) => ({
    ...item,
    contactsCount: contactCounts.get(item.id) ?? 0,
    ...(item.resumeId && deletedResumes.has(item.resumeId) ? { resumeId: undefined } : {}),
    ...(item.coverLetterId && deletedLetters.has(item.coverLetterId) ? { coverLetterId: undefined } : {}),
  }));
  for (const write of mutation.applications ?? []) {
    const saved = next.applications.find((item) => item.id === write.id)!;
    const previous = baseSnapshot.applications.find((item) => item.id === saved.id);
    if (saved.resumeId && saved.resumeId !== previous?.resumeId &&
      !next.resumes.some((item) => item.id === saved.resumeId)) {
      throw new StorageConflictError("The selected resume was removed in another session.");
    }
    if (saved.coverLetterId && saved.coverLetterId !== previous?.coverLetterId &&
      !next.coverLetters.some((item) => item.id === saved.coverLetterId)) {
      throw new StorageConflictError("The selected cover letter was removed in another session.");
    }
  }
  return next;
}

function mergeAssessmentWrites(
  records: Assessment[],
  writes?: readonly Assessment[],
) {
  const merged = [...records];
  for (const write of writes ?? []) {
    const index = merged.findIndex((item) => item.id === write.id);
    if (index >= 0) {
      merged[index] = { ...write, number: merged[index].number };
    } else {
      const peers = merged.filter(
        (item) => item.applicationId === write.applicationId,
      );
      const number = peers.some((item) => item.number === write.number)
        ? getNextAssessmentNumber(peers)
        : write.number;
      merged.push({ ...write, number });
    }
  }
  return merged;
}

function upsertRecords<T extends { id: string }>(
  records: T[],
  writes?: readonly T[],
) {
  if (!writes?.length) {
    return records;
  }

  const writesById = new Map(writes.map((record) => [record.id, record]));
  const merged = records.map((record) => writesById.get(record.id) ?? record);
  const existingIds = new Set(records.map((record) => record.id));

  return [
    ...merged,
    ...writes.filter((record) => !existingIds.has(record.id)),
  ];
}

function removeRecords<T extends { id: string }>(
  records: T[],
  deleteIds?: readonly string[],
) {
  if (!deleteIds?.length) {
    return records;
  }

  const deleted = new Set(deleteIds);
  return records.filter((record) => !deleted.has(record.id));
}

const ACCOUNT_CHANGED_MESSAGE = "Signed-in account changed. Reload the tracker.";
const SESSION_EXPIRED_MESSAGE = "Your session has expired. Reload the tracker to sign in again.";

function documentKeys(snapshot: StorageSnapshot) {
  return [...snapshot.resumes, ...snapshot.coverLetters].map((document) => document.storageKey);
}

function isDefiniteRejection(error: unknown) {
  return error instanceof CloudApiError && error.status >= 400 && error.status < 500;
}

// The UI already validated the file and recorded its fallback MIME, so only fill a missing type here.
function documentBlob(file: Blob, storageKey: string, snapshot: StorageSnapshot) {
  if (file.type) return file;
  const document = [...snapshot.resumes, ...snapshot.coverLetters].find(item => item.storageKey === storageKey);
  return document ? file.slice(0, file.size, document.mimeType) : file;
}

// The cloud adapter never lists every stored file; backups read each one
// with getResumeFile so a failed download is reported, not skipped (#380).
export interface CloudStorageAdapter extends Omit<StorageAdapter, "listResumeFiles"> {
  // Preserve the state the caller read before async refresh can advance it.
  saveSettings(settings: UserSettings, expected?: UserSettings): Promise<void>;
  saveNotificationState(state: NotificationState, expected?: NotificationState): Promise<void>;
  saveAnalyticsSettings(settings: AnalyticsSettings, expected?: AnalyticsSettings): Promise<void>;
  saveTablePreferences(preferences: TablePreferences, expected?: TablePreferences | null): Promise<void>;
  // Revalidate remote state after pending saves; never replay startup migration.
  refresh(): Promise<StorageSnapshot>;
  getAccount(): CloudAccount | null;
  getDocumentCleanupWarning(): string | null;
  subscribeDocumentCleanupWarning(listener: (warning: string | null) => void): () => void;
  getCacheWarning(): string | null;
  subscribeCacheWarning(listener: (warning: string | null) => void): () => void;
  repairCache(): Promise<void>;
  // Last acknowledged server state, for synchronous UI publication after a
  // verified operation. This does not fetch, repair the cache, or rerun startup.
  getCurrentSnapshot(): StorageSnapshot;
}

export function createCloudStorageAdapter({
  api = cloudApiClient,
  cache: injectedCache,
  cacheForAccount = (id) => createIndexedDbStorageAdapter({
    databaseName: `${TRACKER_DB_NAME}:account:${encodeURIComponent(id)}`,
  }),
  legacyCache = indexedDbStorageAdapter,
  confirmLegacyMigration = (account) =>
    window.confirm(
      `Local tracker data was found without an account owner. It may belong to another account. Import it into ${account.email}? The original local data will be kept.`,
    ),
  onAccountChanged = (message: string) => {
    window.dispatchEvent(new CustomEvent("tracker-account-changed", { detail: message }));
    window.location.reload();
  },
}: {
  api?: CloudApiClient;
  cache?: StorageAdapter;
  cacheForAccount?: (accountId: string) => StorageAdapter;
  legacyCache?: StorageAdapter;
  confirmLegacyMigration?: (account: CloudAccount) => boolean | Promise<boolean>;
  onAccountChanged?: (message: string) => void;
} = {}): CloudStorageAdapter {
  let account: CloudAccount | null = null;
  let cache: StorageAdapter | null = null;
  let cloudState: CloudStateEnvelope | null = null;
  let initializePromise: Promise<StorageSnapshot> | null = null;
  let accountIdentityChanged = false;
  let invalidatedMessage = ACCOUNT_CHANGED_MESSAGE;
  let accountGeneration = 0;
  let mutationQueue = Promise.resolve();
  let documentCleanupWarning: string | null = null;
  const cleanupListeners = new Set<(warning: string | null) => void>();
  function getDocumentCleanupWarning() { assertActive(); return documentCleanupWarning; }
  function subscribeDocumentCleanupWarning(listener: (warning: string | null) => void) {
    cleanupListeners.add(listener);
    return () => { cleanupListeners.delete(listener); };
  }
  function reportCleanupFailure(
    message = "Cloud changes were saved, but some document files could not be deleted and may still use storage. Do not repeat the saved change. No automatic cleanup is scheduled.",
  ) {
    documentCleanupWarning = message;
    for (const listener of cleanupListeners) listener(documentCleanupWarning);
  }
  let cacheWarning: string | null = null;
  const cacheListeners = new Set<(warning: string | null) => void>();

  function getCacheWarning() {
    assertActive();
    return cacheWarning;
  }

  function subscribeCacheWarning(listener: (warning: string | null) => void) {
    cacheListeners.add(listener);
    return () => { cacheListeners.delete(listener); };
  }

  function setCacheWarning(warning: string | null) {
    if (cacheWarning === warning) return;
    cacheWarning = warning;
    for (const listener of cacheListeners) listener(warning);
  }

  async function tryCache<T>(operation: () => Promise<T>) {
    const generation = accountGeneration;
    assertActive(generation);
    try {
      const value = await operation();
      assertActive(generation);
      return { value };
    } catch {
      // Account invalidation is authoritative, even if detected during local I/O.
      assertActive(generation);
      setCacheWarning("Browser cache is unavailable. Cloud data remains authoritative; confirmed saves do not need to be repeated.");
      return undefined;
    }
  }

  function getAccount() {
    return account;
  }

  function getCurrentSnapshot(): StorageSnapshot {
    assertActive();
    if (!cloudState) throw new Error("Cloud storage has not been initialized.");
    return structuredClone(cloudState.snapshot);
  }

  function activeCache() {
    assertActive();
    cache ??= injectedCache ?? cacheForAccount(accountId());
    return cache;
  }

  function accountId() {
    assertActive();
    if (!account) throw new Error("Signed-in account has not been verified.");
    return account.id;
  }

  function accountChanged(message = ACCOUNT_CHANGED_MESSAGE) {
    if (accountIdentityChanged) assertActive();
    invalidatedMessage = message;
    accountIdentityChanged = true;
    accountGeneration += 1;
    account = null;
    cache = null;
    cloudState = null;
    initializePromise = null;
    onAccountChanged(message);
    throw new Error(message);
  }

  function assertActive(generation = accountGeneration) {
    if (accountIdentityChanged || generation !== accountGeneration) {
      throw new Error(invalidatedMessage);
    }
  }

  // Fence the public boundary too: a cached result or a local write can finish
  // after invalidation without making another cloud request.
  function guarded<Args extends unknown[], Result>(
    operation: (...args: Args) => Promise<Result>,
  ) {
    return async (...args: Args): Promise<Result> => {
      const generation = accountGeneration;
      assertActive(generation);
      try {
        const result = await operation(...args);
        assertActive(generation);
        return result;
      } catch (error) {
        assertActive(generation);
        throw error;
      }
    };
  }

  function activeCloudState(state: CloudStateEnvelope) {
    assertActive();
    return normalizeCloudState(state);
  }

  async function cloudRequest<T>(operation: Promise<T>): Promise<T> {
    const generation = accountGeneration;
    try {
      const result = await operation;
      assertActive(generation);
      return result;
    } catch (error) {
      assertActive(generation);
      if (error instanceof CloudApiError && error.status === 412) accountChanged();
      // A 401 keeps the page and its unsaved edits (#371): after signing in again,
      // a different account is still caught by verifyAccount or the server's 412.
      if (error instanceof CloudApiError && account && error.status === 403) {
        accountChanged(SESSION_EXPIRED_MESSAGE);
      }
      throw error;
    }
  }

  async function verifyAccount() {
    if (accountIdentityChanged) {
      throw new Error("Signed-in account changed. Reload the tracker.");
    }
    const current = await cloudRequest(api.getSession());
    assertActive();
    if (!current.id || !current.email) {
      throw new Error("The signed-in account has no verified identity.");
    }
    if (account && current.id !== account.id) accountChanged();
    return current;
  }

  async function initialize() {
    if (accountIdentityChanged) {
      throw new Error("Signed-in account changed. Reload the tracker.");
    }
    if (!initializePromise) {
      initializePromise = initializeNow().catch((error) => {
        initializePromise = null;
        throw error;
      });
    }
    await initializePromise;
    await verifyAccount();
    // Startup is memoized, but its snapshot is not a current-state read. Saves
    // may have advanced the acknowledged state while this caller was waiting.
    return getCurrentSnapshot();
  }

  async function initializeNow() {
    const verified = await verifyAccount();
    assertActive();
    account = verified;
    const remoteState = await cloudRequest(api.getState(accountId()));
    assertActive();

    if (remoteState) {
      let current = remoteState;
      cloudState = activeCloudState(current);
      // Persist the entire migration atomically under the existing revision guard.
      for (
        let attempt = 0;
        JSON.stringify(cloudState.snapshot) !==
        JSON.stringify(current.snapshot);
        attempt += 1
      ) {
        try {
          cloudState = activeCloudState(
            await cloudRequest(api.saveState(cloudState.snapshot, cloudState.revision, accountId())),
          );
          break;
        } catch (error) {
          if (
            !(error instanceof CloudRevisionConflictError) ||
            !error.current ||
            attempt >= MAX_CONFLICT_RETRIES - 1
          )
            throw error;
          current = error.current;
          cloudState = activeCloudState(current);
        }
      }
      await refreshCache(cloudState);
      return cloudState.snapshot;
    }

    const scopedSnapshot = normalizeSnapshot(await activeCache().initialize());
    const scopedFiles = await activeCache().listResumeFiles();
    let localSnapshot = scopedSnapshot;
    let localFiles = scopedFiles;
    if (!hasUserData(scopedSnapshot, scopedFiles)) {
      const unownedSnapshot = normalizeSnapshot(await legacyCache.initialize());
      const unownedFiles = await legacyCache.listResumeFiles();
      if (hasUserData(unownedSnapshot, unownedFiles) &&
        await confirmLegacyMigration(account)) {
        localSnapshot = unownedSnapshot;
        localFiles = unownedFiles;
      }
    }
    localFiles = localFiles.map(record => ({ ...record, file: documentBlob(record.file, record.storageKey, localSnapshot) }));
    serializeCloudSnapshot(localSnapshot);
    await Promise.all(
      localFiles.map(({ file, storageKey }) =>
        cloudRequest(api.putResumeFile(storageKey, documentBlob(file, storageKey, localSnapshot), accountId())),
      ),
    );

    try {
      cloudState = activeCloudState(await cloudRequest(api.saveState(localSnapshot, null, accountId())));
    } catch (error) {
      if (!(error instanceof CloudRevisionConflictError) || !error.current) {
        throw error;
      }

      cloudState = activeCloudState(error.current);
    }

    await refreshCache(cloudState, localFiles);
    return normalizeSnapshot(cloudState.snapshot);
  }

  async function ensureInitialized() {
    if (accountIdentityChanged) {
      throw new Error("Signed-in account changed. Reload the tracker.");
    }
    // Startup publishes cloudState before finishing migration/cache work. Wait
    // for that work too, so a late startup import cannot overwrite a newer cache.
    if (initializePromise) {
      await initializePromise;
    } else {
      // A failed migration may leave normalized, unacknowledged cloudState.
      // It is not a completed startup: finish initialization before allowing
      // operations that could race a later startup read or migration.
      await initialize();
    }

    if (!cloudState) {
      throw new Error("Cloud storage did not return an initialized snapshot.");
    }

    await verifyAccount();
    assertActive();

    return cloudState;
  }

  function queueMutation<T>(operation: () => Promise<T>) {
    const result = mutationQueue.then(operation, operation);
    mutationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function mutateSnapshot(
    update: (snapshot: StorageSnapshot) => StorageSnapshot,
    uploadedFiles: readonly ResumeBlobRecord[] = [],
  ) {
    return queueMutation(async () => {
      let mayBeSaved = false;
      try {
        let current = await ensureInitialized();

        for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt += 1) {
          const nextSnapshot = normalizeSnapshot(
            update(structuredClone(current.snapshot)),
          );

          try {
            const saved = normalizeCloudState(
              await cloudRequest(api.saveState(nextSnapshot, current.revision, accountId())),
            );
            assertActive();
            cloudState = saved;
            await refreshCache(saved, uploadedFiles);
            return saved.snapshot;
          } catch (error) {
            if (!(error instanceof CloudRevisionConflictError) || !error.current) {
              // Network/5xx/invalid responses can hide a successful commit.
              mayBeSaved = !isDefiniteRejection(error);
              throw error;
            }

            current = activeCloudState(error.current);
            cloudState = current;
          }
        }

        throw new StorageConflictError("Cloud data changed repeatedly during the save.");
      } catch (error) {
        // The server may already refer to the files of an unconfirmed save.
        if (!mayBeSaved) await removeRejectedUploads(uploadedFiles);
        throw error;
      }
    });
  }

  // Every upload gets a new key, so no saved record can use these files.
  async function removeRejectedUploads(files: readonly ResumeBlobRecord[]) {
    const cleanup = await Promise.allSettled(
      files.map(({ storageKey }) => cloudRequest(api.deleteResumeFile(storageKey, accountId()))),
    );
    if (!accountIdentityChanged && cleanup.some((result) => result.status === "rejected")) {
      reportCleanupFailure("The change was not saved, and its uploaded files could not be deleted and may still use storage. No automatic cleanup is scheduled.");
    }
  }

  async function refreshCache(
    state: CloudStateEnvelope,
    addedFiles: readonly ResumeBlobRecord[] = [],
  ) {
    const { snapshot, revision } = state;
    const repaired = await tryCache(async () => {
      // After any cache failure, replace rather than trust potentially stale bytes.
      // Missing cached documents can be downloaded from the authoritative file API.
      const currentFiles = cacheWarning ? [] : await activeCache().listResumeFiles();
      const filesByKey = new Map(
        [...currentFiles, ...addedFiles].map((record) => [record.storageKey, record]),
      );
      const referencedKeys = new Set(
        [
          ...snapshot.resumes,
          ...(snapshot.coverLetters ?? []),
        ].map((document) => document.storageKey),
      );
      const retainedFiles = [...filesByKey.values()].filter((record) =>
        referencedKeys.has(record.storageKey),
      );

      await activeCache().importSnapshot(snapshot, retainedFiles, revision);
    });
    if (repaired) setCacheWarning(null);
  }

  async function repairCache() {
    // Share the write queue so an older repair cannot overwrite a later commit.
    await queueMutation(async () => {
      // Repair may wait for startup, but must never initiate its cloud migration.
      if (!initializePromise) throw new Error("Cloud storage has not been initialized.");
      const current = await ensureInitialized();
      await refreshCache(current);
    });
  }

  async function refresh() {
    return queueMutation(async () => {
      // Retry unfinished startup normally. A completed startup stays memoized,
      // keeping migration separate from subsequent remote reads.
      await initialize();
      const remote = await cloudRequest(api.getState(accountId()));
      await verifyAccount();
      if (!remote || !cloudState || remote.revision < cloudState.revision) {
        throw new Error("Current cloud state could not be verified. Reload the tracker and inspect the data before retrying.");
      }
      const current = activeCloudState(remote);
      cloudState = current;
      await refreshCache(current);
      return getCurrentSnapshot();
    });
  }

  async function commitMutation(mutation: StorageMutation) {
    // Freeze the editor's baseline before queued work, uploads or conflict responses
    // can advance this adapter's current state. Reuse this intent on every retry.
    const captured = cloudState ? structuredClone(cloudState.snapshot) : null;
    mutation = structuredClone(mutation);
    const initialized = await ensureInitialized();
    const base = captured ?? structuredClone(initialized.snapshot);
    const proposed = applyStorageMutation(initialized.snapshot, mutation, base);
    const resumeFiles = (mutation.resumeFiles ?? []).map(record => ({
      ...record, file: documentBlob(record.file, record.storageKey, proposed),
    }));
    // Reject known-impossible document mutations before uploading their bytes.
    // Ordinary state saves are measured once by the API client, including rebases.
    if (resumeFiles.length) serializeCloudSnapshot(normalizeSnapshot(proposed));

    // Wait for every upload, so none can land after the cleanup below.
    const uploads = await Promise.allSettled(
      resumeFiles.map(({ file, storageKey }) =>
        cloudRequest(api.putResumeFile(storageKey, documentBlob(file, storageKey, proposed), accountId())),
      ),
    );
    const failedUpload = uploads.find((result) => result.status === "rejected");
    if (failedUpload) {
      await removeRejectedUploads(resumeFiles);
      throw failedUpload.reason;
    }
    await mutateSnapshot(
      (snapshot) => applyStorageMutation(snapshot, mutation, base),
      resumeFiles,
    );

    const cleanup = await Promise.allSettled(
      (mutation.deleteResumeFileKeys ?? []).map((storageKey) =>
        cloudRequest(api.deleteResumeFile(storageKey, accountId())),
      ),
    );
    if (accountIdentityChanged) {
      throw new Error("Signed-in account changed. Reload the tracker.");
    }
    if (cleanup.some(result => result.status === "rejected")) reportCleanupFailure();
  }

  async function snapshot() {
    return (await ensureInitialized()).snapshot;
  }

  async function listApplications() {
    return (await snapshot()).applications;
  }

  async function getApplication(id: string) {
    return (await listApplications()).find((application) => application.id === id);
  }

  async function createApplication(application: Application) {
    await commitMutation({ applications: [application], creates: { applications: [application.id] } });
  }

  async function updateApplication(application: Application) {
    await commitMutation({ applications: [application] });
  }

  async function archiveApplication(application: Application) {
    await updateApplication(application);
  }

  async function restoreApplication(application: Application) {
    await updateApplication(application);
  }

  async function deleteApplication(id: string) {
    const before = structuredClone(await snapshot());
    await mutateSnapshot((current) => {
      if (current.applications.some((item) => item.id === id)) {
        for (const key of ["applications", "activities", "contacts", "interviews", "assessments"] as const) {
          const related = (data: StorageSnapshot) => (data[key] ?? []).filter((item) =>
            "applicationId" in item ? item.applicationId === id : item.id === id);
          if (!equalStoredValue(related(before), related(current))) {
            throw new StorageConflictError("Application or its related records changed in another session before deletion.");
          }
        }
      }
      return {
        ...current,
        activities: current.activities.filter(
          (activity) => activity.applicationId !== id,
        ),
        applications: current.applications.filter(
          (application) => application.id !== id,
        ),
        contacts: current.contacts.filter(
          (contact) => contact.applicationId !== id,
        ),
        assessments: (current.assessments ?? []).filter(
          (item) => item.applicationId !== id,
        ),
        interviews: current.interviews.filter(
          (interview) => interview.applicationId !== id,
        ),
      };
    });
  }

  async function listContacts(applicationId?: string) {
    const contacts = (await snapshot()).contacts;
    return applicationId
      ? contacts.filter((contact) => contact.applicationId === applicationId)
      : contacts;
  }

  async function saveContacts(contacts: ApplicationContact[]) {
    await commitMutation({ contacts });
  }

  async function createContact(contact: ApplicationContact) {
    await commitMutation({ contacts: [contact], creates: { contacts: [contact.id] } });
  }

  async function updateContact(contact: ApplicationContact) {
    await commitMutation({ contacts: [contact] });
  }

  async function deleteContact(id: string) {
    await commitMutation({ deleteContactIds: [id] });
  }

  async function listActivities(applicationId?: string) {
    const activities = (await snapshot()).activities;
    return applicationId
      ? activities.filter((activity) => activity.applicationId === applicationId)
      : activities;
  }

  async function appendActivity(activity: Activity) {
    await commitMutation({ activities: [activity] });
  }

  async function deleteActivitiesForApplication(applicationId: string) {
    const before = (await snapshot()).activities.filter((item) => item.applicationId === applicationId);
    await mutateSnapshot((current) => {
      if (!equalStoredValue(before, current.activities.filter((item) => item.applicationId === applicationId))) {
        throw new StorageConflictError("Activities changed in another session before deletion.");
      }
      return { ...current, activities: current.activities.filter((item) => item.applicationId !== applicationId) };
    });
  }

  async function listAssessments(applicationId?: string) {
    const assessments = (await snapshot()).assessments ?? [];
    return applicationId
      ? assessments.filter((item) => item.applicationId === applicationId)
      : assessments;
  }

  async function listInterviews(applicationId?: string) {
    const interviews = (await snapshot()).interviews;
    return applicationId
      ? interviews.filter(
          (interview) => interview.applicationId === applicationId,
        )
      : interviews;
  }

  async function saveInterview(interview: Interview) {
    await commitMutation({ interviews: [interview] });
  }

  async function deleteInterview(id: string) {
    await commitMutation({ deleteInterviewIds: [id] });
  }

  async function deleteInterviewsForApplication(applicationId: string) {
    const before = (await snapshot()).interviews.filter((item) => item.applicationId === applicationId);
    await mutateSnapshot((current) => {
      if (!equalStoredValue(before, current.interviews.filter((item) => item.applicationId === applicationId))) {
        throw new StorageConflictError("Interviews changed in another session before deletion.");
      }
      return { ...current, interviews: current.interviews.filter((item) => item.applicationId !== applicationId) };
    });
  }

  async function listResumeMetadata() {
    return (await snapshot()).resumes;
  }

  async function listCoverLetterMetadata() {
    return (await snapshot()).coverLetters ?? [];
  }

  async function saveCoverLetter(coverLetter: CoverLetterMetadata, file: Blob) {
    await commitMutation({
      coverLetters: [coverLetter],
      creates: { coverLetters: [coverLetter.id] },
      resumeFiles: [{ file, storageKey: coverLetter.storageKey }],
    });
  }

  async function updateCoverLetterMetadata(coverLetter: CoverLetterMetadata) {
    await commitMutation({ coverLetters: [coverLetter] });
  }

  async function deleteCoverLetterMetadata(id: string) {
    await commitMutation({ deleteCoverLetterIds: [id] });
  }

  async function saveResume(resume: ResumeMetadata, file: Blob) {
    await commitMutation({
      resumes: [resume],
      creates: { resumes: [resume.id] },
      resumeFiles: [{ file, storageKey: resume.storageKey }],
    });
  }

  async function createResumeMetadata(resume: ResumeMetadata) {
    await commitMutation({ resumes: [resume], creates: { resumes: [resume.id] } });
  }

  async function updateResumeMetadata(resume: ResumeMetadata) {
    await commitMutation({ resumes: [resume] });
  }

  async function deleteResumeMetadata(id: string) {
    await commitMutation({ deleteResumeIds: [id] });
  }

  async function saveResumeFile(storageKey: string, file: Blob) {
    await queueMutation(async () => {
      const current = await ensureInitialized();
      const typed = documentBlob(file, storageKey, current.snapshot);
      await cloudRequest(api.putResumeFile(storageKey, typed, accountId()));
      await tryCache(() => activeCache().saveResumeFile(storageKey, typed, current.revision));
    });
  }

  async function getResumeFile(storageKey: string) {
    return queueMutation(async () => {
      const current = await ensureInitialized();
      const cached = cacheWarning
        ? undefined
        : await tryCache(() => activeCache().getResumeFile(storageKey));

      if (cached?.value) {
        return cached.value;
      }

      const file = await cloudRequest(api.getResumeFile(storageKey, accountId()));
      await tryCache(() => activeCache().saveResumeFile(storageKey, file, current.revision));
      return file;
    });
  }

  async function deleteResumeFile(storageKey: string) {
    await queueMutation(async () => {
      await ensureInitialized();
      await cloudRequest(api.deleteResumeFile(storageKey, accountId()));
      await tryCache(() => activeCache().deleteResumeFile(storageKey));
    });
  }

  async function clearResumeFiles() {
    await queueMutation(async () => {
      const documents = [
        ...(await listResumeMetadata()),
        ...(await listCoverLetterMetadata()),
      ];
      const cleanup = await Promise.allSettled(
        documents.map((document) => cloudRequest(api.deleteResumeFile(document.storageKey, accountId()))),
      );
      assertActive();
      if (cleanup.some(result => result.status === "rejected")) {
        throw new Error("Some document files could not be deleted. The deletion may be partial; inspect existing files before trying again.");
      }
      await tryCache(() => activeCache().clearResumeFiles());
    });
  }

  async function getSettings() {
    return (await snapshot()).settings;
  }

  async function saveSettings(settings: UserSettings, expected?: UserSettings) {
    const before = structuredClone(expected ?? (await snapshot()).settings);
    await mutateSnapshot((current) => ({ ...current, settings: mergeChangedFields(before, settings, current.settings, "settings") }));
  }

  async function resetSettings() {
    await saveSettings(DEFAULT_USER_SETTINGS);
    return DEFAULT_USER_SETTINGS;
  }

  async function getNotificationState() {
    return (await snapshot()).notificationState;
  }

  async function saveNotificationState(notificationState: NotificationState, expected?: NotificationState) {
    const before = structuredClone(expected ?? (await snapshot()).notificationState);
    await mutateSnapshot((current) => ({ ...current, notificationState: mergeChangedFields(before, notificationState, current.notificationState, "notificationState") }));
  }

  async function getAnalyticsSettings() {
    return (await snapshot()).analyticsSettings;
  }

  async function saveAnalyticsSettings(analyticsSettings: AnalyticsSettings, expected?: AnalyticsSettings) {
    const before = structuredClone(expected ?? (await snapshot()).analyticsSettings);
    await mutateSnapshot((current) => ({ ...current, analyticsSettings: mergeChangedFields(before, analyticsSettings, current.analyticsSettings, "analyticsSettings") }));
  }

  async function getTablePreferences() {
    return (await snapshot()).tablePreferences;
  }

  async function saveTablePreferences(tablePreferences: TablePreferences, expected?: TablePreferences | null) {
    const before = structuredClone(expected === undefined ? (await snapshot()).tablePreferences : expected);
    await mutateSnapshot((current) => {
      if (before && current.tablePreferences) {
        return {
          ...current,
          tablePreferences: mergeChangedFields(before, tablePreferences, current.tablePreferences, "Table preferences"),
        };
      }
      if (!equalStoredValue(before, current.tablePreferences) &&
        !equalStoredValue(tablePreferences, current.tablePreferences)) {
        throw new StorageConflictError("Table preferences changed in another session.");
      }
      return { ...current, tablePreferences };
    });
  }

  async function resetTablePreferences() {
    const before = structuredClone((await snapshot()).tablePreferences);
    await mutateSnapshot((current) => {
      if (!equalStoredValue(before, current.tablePreferences)) {
        throw new StorageConflictError("Table preferences changed in another session.");
      }
      return { ...current, tablePreferences: null };
    });
  }

  async function exportSnapshot() {
    return structuredClone(await snapshot());
  }

  async function importSnapshot(
    importedSnapshot: StorageSnapshot,
    resumeFiles: ResumeBlobRecord[] = [],
  ) {
    // Capture caller-owned data before asynchronous work can change it.
    importedSnapshot = structuredClone(importedSnapshot);
    resumeFiles = resumeFiles.map((record) => ({ ...record }));
    const before = structuredClone(await snapshot());
    const prepared = remapRestoreFiles(normalizeSnapshot({
      ...importedSnapshot,
      settings: normalizeUserSettings(importedSnapshot.settings),
    }), resumeFiles);
    const normalized = prepared.snapshot;
    serializeCloudSnapshot(normalized);
    await validateRestoreFiles(normalized, prepared.files);
    await queueMutation(async () => {
      let current = await ensureInitialized();
      const attempted: string[] = [];
      let saveAttempted = false;
      let definitelyRejected = false;
      try {
        if (!equalStoredValue(before, current.snapshot)) {
          throw new StorageConflictError("Workspace changed in another session during restore.");
        }
        // Stop starting further uploads after failure. A lost response can
        // still leave server work in flight; durable reconciliation is #126.
        // Fresh, unadvertised keys protect all previously committed documents.
        for (const { file, storageKey } of prepared.files) {
          attempted.push(storageKey);
          await cloudRequest(api.putResumeFile(storageKey, file, accountId()));
        }
        for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt++) {
          if (!equalStoredValue(before, current.snapshot)) {
            definitelyRejected = true;
            throw new StorageConflictError("Workspace changed in another session during restore.");
          }
          try {
            saveAttempted = true;
            definitelyRejected = false;
            const saved = activeCloudState(await cloudRequest(
              api.saveState(normalized, current.revision, accountId()),
            ));
            cloudState = saved;
            // Cache failure after an acknowledged commit remains a warning.
            await refreshCache(saved, prepared.files);
            // The commit is confirmed, so files only the replaced workspace
            // used are unreferenced; free them so restores don't fill the quota.
            const kept = new Set(documentKeys(normalized));
            const cleanup = await Promise.allSettled(
              documentKeys(before)
                .filter((key) => !kept.has(key))
                .map((key) => cloudRequest(api.deleteResumeFile(key, accountId()))),
            );
            if (cleanup.some((result) => result.status === "rejected")) reportCleanupFailure();
            return;
          } catch (error) {
            if (!(error instanceof CloudRevisionConflictError) || !error.current) {
              // Network/5xx/invalid responses can hide a successful commit.
              definitelyRejected = isDefiniteRejection(error);
              throw error;
            }
            definitelyRejected = true;
            current = activeCloudState(error.current);
            cloudState = current;
          }
        }
        throw new StorageConflictError("Cloud data changed repeatedly during restore. Preview the backup again before retrying.");
      } catch (error) {
        if (accountIdentityChanged) throw error;
        // Never delete staged files after an ambiguous snapshot outcome: the
        // server may already reference them. Durable reconciliation is #126.
        if (!saveAttempted || definitelyRejected) {
          const cleanup = await Promise.allSettled(attempted.map((key) =>
            cloudRequest(api.deleteResumeFile(key, accountId())),
          ));
          assertActive();
          if (cleanup.some((result) => result.status === "rejected")) {
            throw Object.assign(new Error(`${error instanceof Error ? error.message : "Restore failed."} Some staged files could not be removed and may consume cloud quota. See docs/backups.md before retrying.`), { cause: error });
          }
        } else {
          const retained = attempted.length ? " Staged files were retained to protect any committed restore." : "";
          throw Object.assign(new Error(`${error instanceof Error ? error.message : "Restore failed."} The restore outcome is unconfirmed. Reload and inspect cloud data before retrying.${retained}`), { cause: error });
        }
        throw error;
      }
    });
  }

  return {
    initialize: guarded(initialize),
    refresh: guarded(refresh),
    commitMutation: guarded(commitMutation),
    listApplications: guarded(listApplications),
    getApplication: guarded(getApplication),
    createApplication: guarded(createApplication),
    updateApplication: guarded(updateApplication),
    archiveApplication: guarded(archiveApplication),
    restoreApplication: guarded(restoreApplication),
    deleteApplication: guarded(deleteApplication),
    listContacts: guarded(listContacts),
    saveContacts: guarded(saveContacts),
    createContact: guarded(createContact),
    updateContact: guarded(updateContact),
    deleteContact: guarded(deleteContact),
    listActivities: guarded(listActivities),
    appendActivity: guarded(appendActivity),
    deleteActivitiesForApplication: guarded(deleteActivitiesForApplication),
    listAssessments: guarded(listAssessments),
    listInterviews: guarded(listInterviews),
    saveInterview: guarded(saveInterview),
    deleteInterview: guarded(deleteInterview),
    deleteInterviewsForApplication: guarded(deleteInterviewsForApplication),
    listResumeMetadata: guarded(listResumeMetadata),
    listCoverLetterMetadata: guarded(listCoverLetterMetadata),
    saveCoverLetter: guarded(saveCoverLetter),
    updateCoverLetterMetadata: guarded(updateCoverLetterMetadata),
    deleteCoverLetterMetadata: guarded(deleteCoverLetterMetadata),
    saveResume: guarded(saveResume),
    createResumeMetadata: guarded(createResumeMetadata),
    updateResumeMetadata: guarded(updateResumeMetadata),
    deleteResumeMetadata: guarded(deleteResumeMetadata),
    saveResumeFile: guarded(saveResumeFile),
    getResumeFile: guarded(getResumeFile),
    deleteResumeFile: guarded(deleteResumeFile),
    clearResumeFiles: guarded(clearResumeFiles),
    getSettings: guarded(getSettings),
    saveSettings: guarded(saveSettings),
    resetSettings: guarded(resetSettings),
    getNotificationState: guarded(getNotificationState),
    saveNotificationState: guarded(saveNotificationState),
    getAnalyticsSettings: guarded(getAnalyticsSettings),
    saveAnalyticsSettings: guarded(saveAnalyticsSettings),
    getTablePreferences: guarded(getTablePreferences),
    saveTablePreferences: guarded(saveTablePreferences),
    resetTablePreferences: guarded(resetTablePreferences),
    exportSnapshot: guarded(exportSnapshot),
    importSnapshot: guarded(importSnapshot),
    getAccount,
    getDocumentCleanupWarning,
    subscribeDocumentCleanupWarning,
    getCacheWarning,
    subscribeCacheWarning,
    repairCache: guarded(repairCache),
    getCurrentSnapshot,
  };
}

export const cloudStorageAdapter = createCloudStorageAdapter();

function hasUserData(
  snapshot: StorageSnapshot,
  files: readonly ResumeBlobRecord[],
) {
  return files.length > 0 ||
    [
      snapshot.activities,
      snapshot.applications,
      snapshot.contacts,
      snapshot.coverLetters ?? [],
      snapshot.assessments ?? [],
      snapshot.interviews,
      snapshot.resumes,
    ].some((records) => records.length > 0) ||
    JSON.stringify(snapshot.settings) !== JSON.stringify(DEFAULT_USER_SETTINGS) ||
    snapshot.tablePreferences !== null ||
    JSON.stringify(snapshot.notificationState) !==
      JSON.stringify(DEFAULT_NOTIFICATION_STATE) ||
    JSON.stringify(snapshot.analyticsSettings) !==
      JSON.stringify(DEFAULT_ANALYTICS_SETTINGS);
}

function normalizeCloudState(state: CloudStateEnvelope): CloudStateEnvelope {
  // Reuse the protocol's envelope check before trusting revisions, publishing
  // acknowledged state or writing any server response into the browser cache.
  if (!isCloudStateEnvelope(state)) {
    throw new Error("Cloud storage returned invalid state. Reload the tracker and inspect the data before retrying.");
  }
  return {
    ...state,
    snapshot: normalizeSnapshot(state.snapshot),
  };
}
