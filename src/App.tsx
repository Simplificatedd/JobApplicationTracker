import { useMemo, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { AppDialogs } from "./components/AppDialogs";
import { AppNotice, showNotice } from "./components/AppNotice";
import { AppShell, type ViewKey } from "./components/AppShell";
import { LinkifiedText } from "./components/LinkifiedText";
import { AddApplicationModal } from "./features/applications/AddApplicationModal";
import { ApplicationsPage } from "./features/applications/ApplicationsPage";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage";
import {
  CoverLettersPage,
  ResumesPage,
} from "./features/resumes/ResumesPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { deriveReminderNotifications } from "./lib/reminders";
import { useTrackerStore } from "./store/useTrackerStore";
import { useHashView } from "./hooks/useHashView";
import { useReminderClock } from "./hooks/useReminderClock";
import { getCloudSnapshotSizeWarning } from "./storage/snapshotSize";
import { setDisplayTimeZone } from "./lib/dateTime";

export function App() {
  const [currentView, setCurrentView] = useHashView();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [openApplicationId, setOpenApplicationId] = useState<string | null>(null);
  const tracker = useTrackerStore();
  // Set before anything below renders a time; setting it again is harmless.
  setDisplayTimeZone(tracker.settings.timeZone);
  const now = useReminderClock();
  const sizeWarning = getCloudSnapshotSizeWarning(tracker.trackerDataBytes);
  const notifications = useMemo(
    () =>
      deriveReminderNotifications({
        applications: tracker.applications,
        interviews: tracker.interviews,
        assessments: tracker.assessments,
        notificationState: tracker.notificationState,
        settings: tracker.settings,
        now,
      }),
    [
      tracker.applications,
      tracker.interviews,
      tracker.assessments,
      tracker.notificationState,
      tracker.settings,
      now,
    ],
  );

  const visibleView =
    currentView === "analytics" && !tracker.settings.betaAnalyticsEnabled
      ? "applications"
      : currentView;

  return (
    <AppShell
      currentView={visibleView}
      enableBetaAnalytics={tracker.settings.betaAnalyticsEnabled}
      enableNotificationBell={tracker.settings.enableNotificationBell}
      groupedNotifications={tracker.settings.enableGroupedNotifications}
      navigationDisplayMode={tracker.settings.navigationDisplayMode}
      notifications={notifications}
      onPrimaryAction={() => setIsAddOpen(true)}
      onDismissNotification={tracker.dismissNotification}
      onMarkNotificationsOpened={tracker.markNotificationsOpened}
      onOpenApplicationFromNotification={(id) => {
        setCurrentView("applications");
        setOpenApplicationId(id);
      }}
      onUpdateApplication={tracker.updateApplication}
      onUpdateAssessment={tracker.updateAssessment}
      onUpdateInterview={tracker.updateInterview}
      onViewChange={setCurrentView}
    >
      {tracker.storageError ? (
        <StorageErrorBanner
          message={tracker.storageError}
          onRetry={tracker.retryStorage}
        />
      ) : null}
      {tracker.cacheWarning ? (
        <StorageErrorBanner
          message={tracker.cacheWarning}
          onRetry={() => { void tracker.repairCache(); }}
          retryLabel="Repair browser cache"
        />
      ) : null}
      {tracker.documentCleanupWarning ? <StorageErrorBanner message={tracker.documentCleanupWarning} /> : null}
      {sizeWarning ? <StorageErrorBanner message={sizeWarning} /> : null}
      {tracker.isStorageLoading ? (
        <StorageLoading />
      ) : (
        renderView(
          visibleView,
          tracker,
          openApplicationId,
          () => setOpenApplicationId(null),
          now,
        )
      )}
      {isAddOpen ? (
        <AddApplicationModal
          applications={tracker.applications}
          coverLetters={tracker.coverLetters}
          defaultFollowUpPromptDays={tracker.settings.defaultFollowUpPromptDays}
          isOpen
          onClose={() => setIsAddOpen(false)}
          onCreate={async (...args) => {
            const result = await tracker.createApplication(...args);
            if (result.ok) {
              const { id, jobTitle } = result.value;
              // A job added from another page doesn't appear there, so offer to show it.
              showNotice(
                `Added “${jobTitle}”.`,
                visibleView === "applications"
                  ? undefined
                  : { label: "View", onClick: () => { setCurrentView("applications"); setOpenApplicationId(id); } },
              );
            }
            return result;
          }}
          quickLocation={
            tracker.settings.enableQuickLocation
              ? tracker.settings.quickLocation.trim() || undefined
              : undefined
          }
          resumes={tracker.resumes}
        />
      ) : null}
      <AppDialogs />
      <AppNotice page={visibleView} />
    </AppShell>
  );
}

function StorageErrorBanner({
  message,
  onRetry,
  retryLabel = "Retry",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      className="mb-4 flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
        <p className="min-w-0"><LinkifiedText text={message} /></p>
      </div>
      {onRetry ? <button
        className="touch-target inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-3 font-semibold hover:bg-amber-100"
        onClick={onRetry}
        type="button"
      >
        <RefreshCw aria-hidden="true" size={15} />
        {retryLabel}
      </button> : null}
    </div>
  );
}

export function StorageLoading() {
  return (
    <section
      className="surface-panel flex min-h-[280px] items-center justify-center rounded-lg px-6 py-12 text-center"
      role="status"
    >
      <div>
        <Loader2
          aria-hidden="true"
          className="mx-auto mb-3 text-primary motion-safe:animate-spin"
          size={24}
        />
        <p className="text-base font-semibold text-foreground">
          Loading your cloud tracker
        </p>
        <p className="mt-2 text-sm text-muted">
          Your signed-in workspace is syncing securely.
        </p>
      </div>
    </section>
  );
}

function renderView(
  view: ViewKey,
  tracker: ReturnType<typeof useTrackerStore>,
  openApplicationId: string | null,
  onOpenApplicationHandled: () => void,
  now: Date,
) {
  if (view === "applications" || view === "archive") {
    return (
      <ApplicationsPage
        activities={tracker.activities}
        addContact={tracker.addContact}
        assessmentActions={tracker}
        assessments={tracker.assessments}
        addInterview={tracker.addInterview}
        applications={tracker.applications}
        interviews={tracker.interviews}
        archiveApplication={tracker.archiveApplication}
        contacts={tracker.contacts}
        coverLetters={tracker.coverLetters}
        deleteApplication={tracker.deleteApplication}
        deleteContact={tracker.deleteContact}
        deleteInterview={tracker.deleteInterview}
        dismissedNotificationIds={
          tracker.notificationState.dismissedNotificationIds
        }
        enableDeleteActiveApplications={
          tracker.settings.enableDeleteActiveApplications
        }
        getResumeFile={tracker.getResumeFile}
        getCoverLetterFile={tracker.getCoverLetterFile}
        openApplicationId={openApplicationId}
        onOpenApplicationHandled={onOpenApplicationHandled}
        now={now}
        restoreApplication={tracker.restoreApplication}
        resumes={tracker.resumes}
        settings={tracker.settings}
        tablePreferences={tracker.tablePreferences}
        viewMode={view === "archive" ? "archive" : "active"}
        resetTablePreferences={tracker.resetTablePreferences}
        updateContact={tracker.updateContact}
        updateInterview={tracker.updateInterview}
        updateApplication={tracker.updateApplication}
        updateSettings={tracker.updateSettings}
        updateTablePreferences={tracker.updateTablePreferences}
      />
    );
  }

  if (view === "analytics") {
    return (
      <AnalyticsPage
        activities={tracker.activities}
        assessments={tracker.assessments}
        analyticsSettings={tracker.analyticsSettings}
        applications={tracker.applications}
        interviews={tracker.interviews}
        onUpdateAnalyticsSettings={tracker.updateAnalyticsSettings}
        userSettings={tracker.settings}
      />
    );
  }

  if (view === "resumes") {
    return (
      <ResumesPage
        applications={tracker.applications}
        getResumeFile={tracker.getResumeFile}
        onDeleteResume={tracker.deleteResume}
        onUpdateResume={tracker.updateResume}
        onUploadResume={tracker.uploadResume}
        resumes={tracker.resumes}
      />
    );
  }

  if (view === "coverLetters") {
    return (
      <CoverLettersPage
        applications={tracker.applications}
        coverLetters={tracker.coverLetters}
        getCoverLetterFile={tracker.getCoverLetterFile}
        onDeleteCoverLetter={tracker.deleteCoverLetter}
        onUpdateCoverLetter={tracker.updateCoverLetter}
        onUploadCoverLetter={tracker.uploadCoverLetter}
      />
    );
  }

  return (
    <SettingsPage
      cloudAccountEmail={tracker.cloudAccountEmail}
      onExportApplicationsCsv={tracker.exportApplicationsCsv}
      trackerDataBytes={tracker.trackerDataBytes}
      onExportFullBackup={tracker.exportFullBackup}
      onExportRecoveryBackup={tracker.exportRecoveryBackup}
      onImportFullBackup={tracker.importFullBackup}
      onPreviewBackupImport={tracker.previewBackupImport}
      onResetSettings={tracker.resetSettings}
      onUpdateSettings={tracker.updateSettings}
      settings={tracker.settings}
    />
  );
}
