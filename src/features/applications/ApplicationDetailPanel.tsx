import {
  Archive,
  CalendarCheck,
  CalendarPlus,
  CalendarX,
  Check,
  Download,
  Eye,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  APPLICATION_STATUSES,
  getInterviewTypeLabel,
} from "../../lib/constants";
import { changedDraftFields, getInlineEditorState, type InlineEditorState } from "../../lib/editIntent";
import {
  APPLICATION_SOURCES,
  JOB_TYPE_LABELS,
  PRIORITY_LABELS,
  WORK_MODE_LABELS,
} from "../../lib/domain";
import {
  formatDate,
  formatDateRange,
  formatDateTime,
  formatUpdatedAt,
} from "../../lib/format";
import { getSafeHttpUrl, normalizeApplicationUrl } from "../../lib/urls";
import {
  createHandledFollowUpUpdate,
  normalizeFollowUpDateInput,
  normalizeFollowUpPromptDays,
  validateFollowUpAutoReset,
  validateFollowUpSchedule,
} from "../../lib/followUps";
import { LinkifiedText } from "../../components/LinkifiedText";
import { UnsavedChangesDialog } from "../../components/UnsavedChangesDialog";
import {
  canDeleteApplication,
  confirmApplicationDelete,
} from "./applicationActions";
import { moveMenuFocus } from "./TableCells";
import { firstVisible, NativeModal } from "../../components/NativeModal";
import { usePhoneLayout } from "../../hooks/usePhoneLayout";
import { useVisibleViewportStyle } from "../../hooks/useVisibleViewport";
import type {
  ApplicationUpdate,
  MutationResult,
  PendingResumeUpload,
} from "../../store/useTrackerStore";
import type {
  Activity,
  Application,
  ApplicationContact,
  ApplicationStatus,
  CoverLetterMetadata,
  Interview,
  InterviewInput,
  InterviewUpdate,
  JobType,
  Priority,
  ResumeMetadata,
  WorkMode,
} from "../../types/application";
import { StatusBadge } from "./StatusBadge";
import { createStatusQuickEdit } from "./applicationQuickEdits";
import {
  AssessmentsSection,
  type AssessmentSectionProps,
} from "./AssessmentsSection";
import { FormSection } from "./FormSection";
import { InterviewsSection } from "./InterviewsSection";
import { suggestStatusAfterRemoval } from "../../lib/stageStatus";
import {
  FollowUpAutoResetControls,
  FollowUpScheduleControls,
} from "./FollowUpControls";

interface ApplicationDetailPanelProps extends AssessmentSectionProps {
  activities: Activity[];
  application: Application;
  contacts: ApplicationContact[];
  coverLetter?: CoverLetterMetadata;
  coverLetterActionError: string;
  coverLetters: CoverLetterMetadata[];
  enableDeleteActiveApplications: boolean;
  onArchive: (id: string) => Promise<MutationResult>;
  onClose: () => void;
  onDelete: (id: string) => Promise<MutationResult>;
  onRestore: (id: string) => Promise<MutationResult>;
  onAddInterview: (
    input: InterviewInput,
  ) => Promise<MutationResult<Interview>>;
  onDeleteInterview: (id: string) => Promise<MutationResult>;
  onDownloadCoverLetter: (coverLetter: CoverLetterMetadata) => Promise<void>;
  onDownloadResume: (resume: ResumeMetadata) => Promise<void>;
  // Opens the Contacts panel ready to add a contact; omitted, no Add contact button.
  onOpenContacts?: () => void;
  onPreviewResume: (resume: ResumeMetadata) => Promise<void>;
  onPreviewCoverLetter: (coverLetter: CoverLetterMetadata) => Promise<void>;
  onUpdate: (
    id: string,
    input: ApplicationUpdate,
    pendingResume?: PendingResumeUpload,
    pendingCoverLetter?: PendingResumeUpload,
    expectedApplication?: Application,
  ) => Promise<MutationResult>;
  onUpdateInterview: (
    id: string,
    input: InterviewUpdate,
    expectedInterview?: Interview,
  ) => Promise<MutationResult<Interview>>;
  interviews: Interview[];
  resume?: ResumeMetadata;
  resumes: ResumeMetadata[];
  resumeActionError: string;
  workingResumeId: string | null;
  workingCoverLetterId: string | null;
}

export function ApplicationDetailPanel({
  assessments,
  assessmentActions,
  activities,
  application,
  contacts,
  coverLetter,
  coverLetterActionError,
  coverLetters,
  enableDeleteActiveApplications,
  interviews,
  onAddInterview,
  onArchive,
  onClose,
  onDelete,
  onDeleteInterview,
  onDownloadCoverLetter,
  onDownloadResume,
  onOpenContacts,
  onPreviewResume,
  onPreviewCoverLetter,
  onRestore,
  onUpdate,
  onUpdateInterview,
  resume,
  resumes,
  resumeActionError,
  workingResumeId,
  workingCoverLetterId,
}: ApplicationDetailPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const isPhone = usePhoneLayout();
  const editViewportStyle = useVisibleViewportStyle(isEditing && isPhone);
  const [interviewEditor, setInterviewEditor] = useState<InlineEditorState>("closed");
  const [assessmentEditor, setAssessmentEditor] = useState<InlineEditorState>("closed");
  const [notesEditor, setNotesEditor] = useState<InlineEditorState>("closed");
  const nestedEditors = [interviewEditor, assessmentEditor, notesEditor];
  const nestedEditorOpen = nestedEditors.some((state) => state !== "closed");
  const nestedEditorSaving = nestedEditors.includes("saving");
  const [isActionPending, setIsActionPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  // Shows a chosen status while it saves; cleared when the save settles.
  const [pendingStatus, setPendingStatus] = useState<ApplicationStatus | null>(null);
  const headerActionsDisabled = nestedEditorOpen || isActionPending;
  const [isDiscardWarningOpen, setIsDiscardWarningOpen] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(application));
  const [editBase, setEditBase] = useState(() => structuredClone(application));
  const [resumeUploadError, setResumeUploadError] = useState("");
  const [coverLetterUploadError, setCoverLetterUploadError] = useState("");
  const [resumeUploadFile, setResumeUploadFile] = useState<File | null>(null);
  const [coverLetterUploadFile, setCoverLetterUploadFile] =
    useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [followUpError, setFollowUpError] = useState("");
  const [followUpAutoResetError, setFollowUpAutoResetError] = useState("");
  const [titleError, setTitleError] = useState("");
  const [urlError, setUrlError] = useState("");
  const actionsRef = useRef<HTMLDivElement>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isActionsMenuOpen) {
      return;
    }

    // Not blur-based: Safari and macOS Firefox do not focus a clicked button,
    // so a blur check would close the menu before an item's click landed.
    function closeOnOutsideEvent(event: Event) {
      if (!actionsRef.current?.contains(event.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeOnOutsideEvent);
    document.addEventListener("focusin", closeOnOutsideEvent);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideEvent);
      document.removeEventListener("focusin", closeOnOutsideEvent);
    };
  }, [isActionsMenuOpen]);

  // Returns focus to the trigger so keyboard users stay in the header.
  function closeActionsMenu() {
    setIsActionsMenuOpen(false);
    actionsTriggerRef.current?.focus();
  }

  // The page behind this modal is inert, so action failures are shown here.
  // Pending actions also block repeat clicks while a slow save completes.
  async function runHeaderAction(
    action: (id: string) => Promise<MutationResult>,
  ) {
    setIsActionPending(true);
    setActionError("");
    const result = await action(application.id);
    setIsActionPending(false);

    if (!result.ok) {
      setActionError(result.error);
    }
  }

  function startEditing() {
    if (nestedEditorOpen) return;
    setEditBase(structuredClone(application));
    setDraft(toDraft(application));
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setFollowUpError("");
    setFollowUpAutoResetError("");
    setTitleError("");
    setUrlError("");
    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setIsEditing(true);
  }

  async function saveChanges() {
    if (!draft.jobTitle.trim()) {
      setTitleError("Job Title is required.");
      return;
    }

    setTitleError("");
    // Only check an edited URL, so an older saved value never blocks other edits.
    const urlChanged = draft.applicationUrl !== (editBase.applicationUrl ?? "");
    const urlValidationError = urlChanged ? normalizeApplicationUrl(draft.applicationUrl).error : undefined;
    if (urlValidationError) {
      setUrlError(urlValidationError);
      document.getElementById("edit-application-url")?.focus();
      return;
    }

    setUrlError("");
    const followUpValidationError = validateFollowUpSchedule(
      draft.followUpNeeded ? "compulsory" : "optional",
      draft.followUpDate,
    );

    if (followUpValidationError) {
      setFollowUpError(followUpValidationError);
      return;
    }

    setFollowUpError("");

    const followUpAutoResetValidationError = validateFollowUpAutoReset(
      draft.followUpAutoResetEnabled,
      draft.followUpPromptDays,
    );

    if (followUpAutoResetValidationError) {
      setFollowUpAutoResetError(followUpAutoResetValidationError);
      return;
    }

    setFollowUpAutoResetError("");
    setResumeUploadError("");
    setCoverLetterUploadError("");
    const update = applicationDraftToUpdate(draft, editBase);
    // Any write sets Last updated, so a save with nothing changed only leaves Edit mode.
    if (Object.keys(update).length === 0 && !resumeUploadFile && !coverLetterUploadFile) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    const result = await onUpdate(
      application.id,
      update,
      resumeUploadFile
        ? {
            file: resumeUploadFile,
            options: {
              displayName: draft.resumeUploadName,
              markAsUsed: true,
              versionLabel: draft.resumeUploadVersion,
            },
          }
        : undefined,
      coverLetterUploadFile
        ? {
            file: coverLetterUploadFile,
            options: {
              displayName: draft.coverLetterUploadName,
              markAsUsed: true,
              versionLabel: draft.coverLetterUploadVersion,
            },
          }
        : undefined,
      editBase,
    );
    setIsSaving(false);

    if (!result.ok) {
      setResumeUploadError(result.error);
      setCoverLetterUploadError(result.error);
      return;
    }

    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setIsEditing(false);
  }

  function cancelEditing() {
    if (isSaving) {
      return;
    }

    setDraft(toDraft(application));
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setFollowUpError("");
    setFollowUpAutoResetError("");
    setTitleError("");
    setUrlError("");
    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setIsEditing(false);
  }

  function requestClose() {
    // Covers Escape, the backdrop and the Close button.
    if (isSaving || nestedEditorSaving || isActionPending) {
      return;
    }

    if (
      nestedEditors.includes("dirty") ||
      (isEditing &&
        (isDraftDirty(draft, editBase) ||
          resumeUploadFile ||
          coverLetterUploadFile))
    ) {
      setIsDiscardWarningOpen(true);
      return;
    }

    onClose();
  }

  function discardAndClose() {
    setIsDiscardWarningOpen(false);
    setDraft(toDraft(application));
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setIsEditing(false);
    onClose();
  }


  return (
    <NativeModal
      // Crossing 768px swaps the phone row for a card or table row (or back),
      // hiding the opener; land on this application's visible entry instead.
      fallbackFocus={() => findApplicationFocusTarget(application.id)}
      labelledBy="application-detail-title"
      onRequestClose={requestClose}
      className="application-detail-panel modal-overlay fixed inset-0 z-40 flex justify-end p-0 md:p-4"
    >
      {/* While editing on a phone, size to what the keyboard leaves visible. */}
      <div
        className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-surface shadow-popover md:rounded-lg"
        style={editViewportStyle}
      >
        <header
          className={`flex items-start justify-between gap-4 border-b border-border px-4 py-3 sm:px-6 md:py-4 ${
            isEditing ? "" : "max-md:border-b-0"
          }`}
        >
          <div className="min-w-0">
            {application.company ? (
              <p className="text-sm font-medium text-muted">
                {application.company}
              </p>
            ) : null}
            <h2
              className="mt-1 line-clamp-2 break-words text-xl font-semibold text-foreground sm:line-clamp-1"
              id="application-detail-title"
            >
              {application.jobTitle}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isEditing ? (
              <>
                {/* Phones use the labelled footer actions below instead. */}
                <button
                  className="icon-button hidden md:inline-flex"
                  disabled={isSaving}
                  onClick={saveChanges}
                  type="button"
                >
                  <Check aria-hidden="true" size={18} />
                  <span className="sr-only">
                    {isSaving ? "Saving" : "Save"}
                  </span>
                </button>
                <button
                  className="icon-button hidden md:inline-flex"
                  disabled={isSaving}
                  onClick={cancelEditing}
                  type="button"
                >
                  <X aria-hidden="true" size={18} />
                  <span className="sr-only">Cancel</span>
                </button>
              </>
            ) : (
              <>
                <div
                  className="relative"
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && isActionsMenuOpen) {
                      // Close only the menu, not the detail dialog, wherever
                      // focus sits (a disabled item leaves it on the trigger).
                      event.preventDefault();
                      event.stopPropagation();
                      closeActionsMenu();
                    }
                  }}
                  ref={actionsRef}
                >
                  <button
                    aria-controls={isActionsMenuOpen ? "application-detail-actions" : undefined}
                    aria-expanded={isActionsMenuOpen}
                    aria-haspopup="menu"
                    className="icon-button"
                    // Stays enabled while an action saves so focus is not lost;
                    // the menu items are disabled instead.
                    disabled={nestedEditorOpen}
                    onClick={() =>
                      // Closing through the helper keeps focus here in Safari,
                      // where a clicked button does not take focus.
                      isActionsMenuOpen
                        ? closeActionsMenu()
                        : setIsActionsMenuOpen(true)
                    }
                    ref={actionsTriggerRef}
                    title="More actions"
                    type="button"
                  >
                    <MoreHorizontal aria-hidden="true" size={18} />
                    <span className="sr-only">More actions</span>
                  </button>
                  {isActionsMenuOpen ? (
                    // Rendered inside the modal dialog: a body portal would sit
                    // behind the dialog's top layer and be inert.
                    <div
                      className="absolute right-0 top-full z-10 mt-1 w-52 rounded-lg border border-border bg-surface p-1 shadow-popover"
                      id="application-detail-actions"
                      onKeyDown={moveMenuFocus}
                      role="menu"
                    >
                      <button
                        autoFocus
                        disabled={isActionPending}
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground hover:bg-slate-50 touch:py-3"
                        onClick={() => {
                          closeActionsMenu();
                          void runHeaderAction(
                            application.archivedAt ? onRestore : onArchive,
                          );
                        }}
                        role="menuitem"
                        type="button"
                      >
                        {application.archivedAt ? (
                          <RotateCcw aria-hidden="true" size={16} />
                        ) : (
                          <Archive aria-hidden="true" size={16} />
                        )}
                        {application.archivedAt ? "Restore" : "Archive"}
                      </button>
                      {canDeleteApplication(
                        application,
                        enableDeleteActiveApplications,
                      ) ? (
                        <button
                          disabled={isActionPending}
                          className="mt-1 flex w-full items-center gap-2 rounded-md bg-red-600 px-3 py-2 text-left text-sm font-semibold text-white hover:bg-red-700 touch:py-3"
                          onClick={() => {
                            closeActionsMenu();
                            if (confirmApplicationDelete(application)) {
                              void runHeaderAction(onDelete);
                            }
                          }}
                          role="menuitem"
                          type="button"
                        >
                          <Trash2 aria-hidden="true" size={16} />
                          Delete
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <button className="icon-button" disabled={headerActionsDisabled} onClick={startEditing} title="Edit" type="button">
                  <Pencil aria-hidden="true" size={18} />
                  <span className="sr-only">Edit</span>
                </button>
              </>
            )}
            <button
              className="icon-button"
              disabled={isSaving || nestedEditorSaving || isActionPending}
              onClick={requestClose}
              title="Close"
              type="button"
            >
              <X aria-hidden="true" size={18} />
              <span className="sr-only">Close</span>
            </button>
          </div>
        </header>

        {/* Phones keep the status in the sticky header area and change it in
            place; the table's quick-edit popover cannot open in a modal. */}
        {!isEditing ? (
          <label className="block border-b border-border px-4 pb-3 sm:px-6 md:hidden">
            <span className="sr-only">Application status</span>
            <select
              className="field-control h-11 w-auto max-w-full py-1 text-sm font-semibold"
              // Like the actions trigger, it stays enabled while saving so
              // focus is not lost; changes wait for the save to settle.
              disabled={nestedEditorOpen}
              onChange={(event) => {
                if (isActionPending) return;
                const status = event.target.value as ApplicationStatus;
                setPendingStatus(status);
                void runHeaderAction((id) =>
                  onUpdate(id, createStatusQuickEdit(status)),
                ).finally(() => setPendingStatus(null));
              }}
              value={pendingStatus ?? application.status}
            >
              {APPLICATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {actionError ? <p className="px-4 py-2 text-sm font-medium text-destructive" role="alert">{actionError}</p> : null}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          {isEditing ? (
            <EditForm
              coverLetterUploadError={coverLetterUploadError}
              coverLetters={coverLetters}
              draft={draft}
              followUpAutoResetError={followUpAutoResetError}
              followUpError={followUpError}
              titleError={titleError}
              urlError={urlError}
              onFollowUpAutoResetChange={() =>
                setFollowUpAutoResetError("")
              }
              onFollowUpChange={() => setFollowUpError("")}
              resumeUploadError={resumeUploadError}
              resumes={resumes}
              setDraft={setDraft}
              setCoverLetterUploadFile={setCoverLetterUploadFile}
              setResumeUploadFile={setResumeUploadFile}
            />
          ) : (
            <ReadOnlyDetails
              onInterviewEditingChange={setInterviewEditor}
              onAssessmentEditingChange={setAssessmentEditor}
              onNotesEditingChange={setNotesEditor}
              onOpenContacts={onOpenContacts}
              activities={activities}
              application={application}
              contacts={contacts}
              coverLetter={coverLetter}
              coverLetterActionError={coverLetterActionError}
              assessments={assessments}
              assessmentActions={assessmentActions}
              interviews={interviews}
              onAddInterview={onAddInterview}
              onDeleteInterview={onDeleteInterview}
              onDownloadCoverLetter={onDownloadCoverLetter}
              onDownloadResume={onDownloadResume}
              onPreviewResume={onPreviewResume}
              onPreviewCoverLetter={onPreviewCoverLetter}
              onUpdate={onUpdate}
              onUpdateInterview={onUpdateInterview}
              resume={resume}
              resumeActionError={resumeActionError}
              workingResumeId={workingResumeId}
              workingCoverLetterId={workingCoverLetterId}
            />
          )}
        </div>
        {isEditing ? (
          <footer className="grid grid-cols-2 gap-2 border-t border-border px-4 py-3 sm:px-6 md:hidden">
            <button
              className="h-11 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50"
              disabled={isSaving}
              onClick={cancelEditing}
              type="button"
            >
              Cancel
            </button>
            <button
              className="h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700"
              disabled={isSaving}
              onClick={saveChanges}
              type="button"
            >
              {isSaving ? "Saving..." : "Save"}
            </button>
          </footer>
        ) : null}
        {isDiscardWarningOpen ? (
          <UnsavedChangesDialog
            body="Discard unsaved changes and close details?"
            confirmLabel="Discard and close"
            onCancel={() => setIsDiscardWarningOpen(false)}
            onConfirm={discardAndClose}
          />
        ) : null}
      </div>
    </NativeModal>
  );
}

function ReadOnlyDetails({
  onInterviewEditingChange,
  onAssessmentEditingChange,
  onNotesEditingChange,
  onOpenContacts,
  assessments,
  assessmentActions,
  activities,
  application,
  contacts,
  coverLetter,
  coverLetterActionError,
  interviews,
  onAddInterview,
  onDeleteInterview,
  onDownloadCoverLetter,
  onDownloadResume,
  onPreviewResume,
  onPreviewCoverLetter,
  onUpdate,
  onUpdateInterview,
  resume,
  resumeActionError,
  workingResumeId,
  workingCoverLetterId,
}: {
  onInterviewEditingChange: (state: InlineEditorState) => void;
  onAssessmentEditingChange: (state: InlineEditorState) => void;
  onNotesEditingChange: (state: InlineEditorState) => void;
  onOpenContacts?: () => void;
  activities: Activity[];
  application: Application;
  contacts: ApplicationContact[];
  coverLetter?: CoverLetterMetadata;
  coverLetterActionError: string;
  interviews: Interview[];
  onAddInterview: (
    input: InterviewInput,
  ) => Promise<MutationResult<Interview>>;
  onDeleteInterview: (id: string) => Promise<MutationResult>;
  onDownloadCoverLetter: (coverLetter: CoverLetterMetadata) => Promise<void>;
  onDownloadResume: (resume: ResumeMetadata) => Promise<void>;
  onPreviewResume: (resume: ResumeMetadata) => Promise<void>;
  onPreviewCoverLetter: (coverLetter: CoverLetterMetadata) => Promise<void>;
  onUpdate: (
    id: string,
    input: ApplicationUpdate,
    pendingResume?: PendingResumeUpload,
    pendingCoverLetter?: PendingResumeUpload,
    expectedApplication?: Application,
  ) => Promise<MutationResult>;
  onUpdateInterview: (
    id: string,
    input: InterviewUpdate,
    expectedInterview?: Interview,
  ) => Promise<MutationResult<Interview>>;
  resume?: ResumeMetadata;
  resumeActionError: string;
  workingResumeId: string | null;
  workingCoverLetterId: string | null;
} & AssessmentSectionProps) {
  const safeApplicationUrl = getSafeHttpUrl(application.applicationUrl);
  function changeFollowUpDate() {
    const nextDate = window.prompt(
      application.followUpNeeded
        ? "Set the compulsory follow-up date (YYYY-MM-DD)"
        : "Set the optional follow-up date (YYYY-MM-DD), or leave blank for No Follow-Up",
      application.followUpDate ?? "",
    );

    if (nextDate === null) {
      return;
    }

    const followUpDate = normalizeFollowUpDateInput(nextDate);

    const validationError = validateFollowUpSchedule(
      application.followUpNeeded ? "compulsory" : "optional",
      nextDate,
    );

    if (followUpDate === null || validationError) {
      window.alert(validationError ?? "Use a valid YYYY-MM-DD date.");
      return;
    }

    onUpdate(application.id, {
      followUpDate,
      followUpNeeded: application.followUpNeeded,
    });
  }

  function clearFollowUpDate() {
    onUpdate(application.id, {
      followUpDate: undefined,
      followUpNeeded: application.followUpNeeded,
    });
  }

  function handleFollowUp() {
    onUpdate(application.id, createHandledFollowUpUpdate(application));
  }

  const isPhone = usePhoneLayout();
  const [statusPrompt, setStatusPrompt] = useState<RemovedStage | null>(null);
  const [statusChangeError, setStatusChangeError] = useState("");
  // Derived from what is shown now, so a later delete, or a status changed
  // elsewhere while the prompt is open, is taken into account.
  const suggestedStatus = statusPrompt
    ? suggestStatusAfterRemoval(application.status, statusPrompt, {
        interviews: interviews.length,
        assessments: assessments.length,
      })
    : undefined;
  // A prompt hidden because the status changed elsewhere is dropped, so it
  // can't reappear later without the user removing anything.
  useEffect(() => {
    if (statusPrompt && !suggestedStatus) setStatusPrompt(null);
  }, [statusPrompt, suggestedStatus]);

  // R6-R9 (#228): after the last interview or assessment goes, offer the
  // status the remaining records support. Keep status is the default.
  function offerStatusChange(
    removed: RemovedStage,
    remaining: { interviews: number; assessments: number },
  ) {
    if (!suggestStatusAfterRemoval(application.status, removed, remaining)) return;
    // The delete or convert button is gone; return focus to this section.
    firstVisible(`[data-stage-add="${removed}"]`)?.focus();
    setStatusChangeError("");
    setStatusPrompt(removed);
  }

  async function deleteInterview(id: string) {
    const result = await onDeleteInterview(id);
    if (result.ok) {
      offerStatusChange("interview", {
        interviews: interviews.filter((item) => item.id !== id).length,
        assessments: assessments.length,
      });
    }
    return result;
  }

  async function convertInterview(id: string) {
    const result = await assessmentActions.convertInterviewToAssessment(id);
    if (result.ok) {
      offerStatusChange("interview", {
        interviews: interviews.filter((item) => item.id !== id).length,
        assessments: assessments.length + 1,
      });
    }
    return result;
  }

  async function deleteAssessment(id: string) {
    const result = await assessmentActions.deleteAssessment(id);
    if (result.ok) {
      offerStatusChange("assessment", {
        interviews: interviews.length,
        assessments: assessments.filter((item) => item.id !== id).length,
      });
    }
    return result;
  }

  async function changeStatus(to: ApplicationStatus) {
    setStatusPrompt(null);
    setStatusChangeError("");
    // The status shown in the prompt is the baseline, so a change made
    // elsewhere in the meantime is a conflict instead of an overwrite.
    const result = await onUpdate(application.id, createStatusQuickEdit(to), undefined, undefined, application);
    if (!result.ok) setStatusChangeError(result.error);
  }

  const sections = {
    facts: (
      <Fragment key="facts">
        {isPhone ? (
          <h3 className="text-sm font-semibold text-foreground">Key facts</h3>
        ) : null}
        <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          <InfoTile className="max-md:hidden" label="Status">
            <StatusBadge status={application.status} />
          </InfoTile>
          <InfoTile label="Priority">
            {PRIORITY_LABELS[application.priority]}
          </InfoTile>
          <InfoTile label="Last updated">
            {formatUpdatedAt(application.updatedAt)}
          </InfoTile>
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <DetailRow label="Location" value={application.location} />
          <DetailRow
            label="Work mode"
            value={WORK_MODE_LABELS[application.workMode]}
          />
          <DetailRow
            label="Job type"
            value={JOB_TYPE_LABELS[application.jobType]}
          />
          <DetailRow label="Source" value={application.source} />
          <DetailRow label="Date applied" value={formatDate(application.dateApplied)} />
          {application.status === "Offered" || application.offerDeadline ? (
            <DetailRow
              label="Offer deadline"
              value={formatDateTime(application.offerDeadline)}
            />
          ) : null}
          <DetailRow
            label="Role dates"
            value={formatDateRange(
              application.roleStartDate,
              application.roleEndDate,
            )}
          />
          <DetailRow
            label="Follow-up"
            value={
              application.followUpNeeded
                ? application.followUpDate
                  ? `Compulsory / ${formatDate(application.followUpDate)}`
                  : "Compulsory / Date required"
                : application.followUpDate
                  ? `Optional / ${formatDate(application.followUpDate)}`
                  : "No Follow-Up"
            }
          />
          <DetailRow
            label="Follow-up auto-reset"
            value={
              application.followUpAutoResetEnabled
                ? `On / ${application.followUpPromptDays ?? 7} days`
                : "Off"
            }
          />
          <DetailRow
            label="Current interview"
            value={formatInterviewSummary(application)}
          />
          <ResumeDetail
            error={resumeActionError}
            isWorking={resume?.id === workingResumeId}
            onDownload={onDownloadResume}
            onPreview={onPreviewResume}
            resume={resume}
          />
          <DocumentDetail
            document={coverLetter}
            error={coverLetterActionError}
            isWorking={coverLetter?.id === workingCoverLetterId}
            label="Cover letter"
            onDownload={onDownloadCoverLetter}
            onPreview={onPreviewCoverLetter}
          />
          <DetailRow label="Salary / pay" value={application.salary} />
        </section>

        {!application.archivedAt ? (
          <section>
            <h3 className="text-sm font-semibold text-foreground">
              Follow-up actions
            </h3>
            <div className="mt-3 flex flex-wrap gap-2">
              <DetailActionButton onClick={changeFollowUpDate}>
                <CalendarPlus aria-hidden="true" size={16} />
                Change date
              </DetailActionButton>
              {!application.followUpNeeded && application.followUpDate ? (
                <DetailActionButton onClick={clearFollowUpDate}>
                  <CalendarX aria-hidden="true" size={16} />
                  Clear date
                </DetailActionButton>
              ) : null}
              {application.followUpDate ? (
                <DetailActionButton onClick={handleFollowUp}>
                <CalendarCheck aria-hidden="true" size={16} />
                  Follow-up handled
                </DetailActionButton>
              ) : null}
            </div>
          </section>
        ) : null}

        {safeApplicationUrl ? (
          <a
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-blue-700"
            href={safeApplicationUrl}
            rel="noreferrer"
            target="_blank"
          >
            Open application link
            <ExternalLink aria-hidden="true" size={16} />
          </a>
        ) : null}
      </Fragment>
    ),
    description: (
      <TextBlock
        key="description"
        label="Job description"
        value={application.jobDescription}
      />
    ),
    notes: (
      <NotesSection
        application={application}
        key="notes"
        onEditingChange={onNotesEditingChange}
        onUpdate={onUpdate}
      />
    ),
    schedule: (
      <Fragment key="schedule">
        {statusChangeError ? (
          <p className="text-sm font-medium text-destructive" role="alert">
            {statusChangeError}
          </p>
        ) : null}
        <AssessmentsSection
          onEditingChange={onAssessmentEditingChange}
          application={application}
          assessments={assessments}
          assessmentActions={{ ...assessmentActions, deleteAssessment }}
        />
        <InterviewsSection
          onEditingChange={onInterviewEditingChange}
          onConvert={convertInterview}
          application={application}
          interviews={interviews}
          onAdd={onAddInterview}
          onDelete={deleteInterview}
          onUpdate={onUpdateInterview}
        />
      </Fragment>
    ),
    contacts: (
      <section key="contacts">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">Contacts</h3>
          {onOpenContacts && !application.archivedAt ? (
            <button
              className={SECTION_ACTION_CLASS}
              onClick={onOpenContacts}
              type="button"
            >
              <Plus aria-hidden="true" size={16} />
              Add contact
            </button>
          ) : null}
        </div>
        <div className="mt-3 grid gap-2">
          {contacts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted">
              No contacts linked.
            </p>
          ) : (
            contacts.map((contact) => (
              <div className="rounded-lg border border-border p-3" key={contact.id}>
                <p className="text-sm font-semibold text-foreground">
                  {contact.name}
                </p>
                {[contact.role, contact.email, contact.phone].some(Boolean) ? (
                  <p className="mt-1 text-sm text-muted">
                    {[contact.role, contact.email, contact.phone]
                      .filter(Boolean)
                      .join(" / ")}
                  </p>
                ) : null}
                {contact.notes ? (
                  <p className="mt-2 text-sm text-foreground">{contact.notes}</p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </section>
    ),
    activity: isPhone ? (
      <details key="activity">
        {/* Padded to a 44px tap target; display stays list-item to keep the marker. */}
        <summary className="cursor-pointer py-3 text-sm font-semibold text-foreground">
          Activity ({activities.length})
        </summary>
        <div className="space-y-2">
          {activities.length === 0 ? (
            <p className="text-sm text-muted">No activity yet.</p>
          ) : (
            activities.map((activity) => (
              <div className="rounded-lg border border-border px-3 py-2" key={activity.id}>
                <p className="text-sm text-foreground">{activity.message}</p>
                <p className="mt-1 text-xs text-muted">
                  {formatUpdatedAt(activity.createdAt)}
                </p>
              </div>
            ))
          )}
        </div>
      </details>
    ) : (
      <section key="activity">
        <h3 className="text-sm font-semibold text-foreground">Activity</h3>
        <div className="mt-3 space-y-2">
          {activities.length === 0 ? (
            <p className="text-sm text-muted">No activity yet.</p>
          ) : (
            activities.map((activity) => (
              <div className="rounded-lg border border-border px-3 py-2" key={activity.id}>
                <p className="text-sm text-foreground">{activity.message}</p>
                <p className="mt-1 text-xs text-muted">
                  {formatUpdatedAt(activity.createdAt)}
                </p>
              </div>
            ))
          )}
        </div>
      </section>
    ),
  };
  // Phones read the description first; wider screens keep the original order.
  // Keyed sections move without losing an open interview or assessment edit.
  const order: Array<keyof typeof sections> = isPhone
    ? ["description", "notes", "schedule", "facts", "contacts", "activity"]
    : ["facts", "description", "notes", "schedule", "contacts", "activity"];

  return (
    <div className="space-y-6">
      {order.map((key) => sections[key])}
      {statusPrompt && suggestedStatus ? (
        <UnsavedChangesDialog
          body={`No ${statusPrompt}s remain. Move this application from ${application.status} back to ${suggestedStatus}? You can change the status again at any time.`}
          cancelLabel="Keep status"
          confirmLabel="Change status"
          confirmTone="primary"
          onCancel={() => setStatusPrompt(null)}
          onConfirm={() => void changeStatus(suggestedStatus)}
          title="Change status?"
        />
      ) : null}
    </div>
  );
}

type RemovedStage = "interview" | "assessment";


function DetailActionButton({
  children,
  disabled = false,
  onClick,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 max-md:min-h-11"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function EditForm({
  coverLetterUploadError,
  coverLetters,
  draft,
  followUpAutoResetError,
  followUpError,
  onFollowUpAutoResetChange,
  onFollowUpChange,
  resumeUploadError,
  resumes,
  setDraft,
  setCoverLetterUploadFile,
  setResumeUploadFile,
  titleError,
  urlError,
}: {
  coverLetterUploadError: string;
  coverLetters: CoverLetterMetadata[];
  draft: ApplicationDraft;
  followUpAutoResetError: string;
  followUpError: string;
  onFollowUpAutoResetChange: () => void;
  onFollowUpChange: () => void;
  resumeUploadError: string;
  resumes: ResumeMetadata[];
  setDraft: React.Dispatch<React.SetStateAction<ApplicationDraft>>;
  setCoverLetterUploadFile: (file: File | null) => void;
  setResumeUploadFile: (file: File | null) => void;
  titleError: string;
  urlError: string;
}) {
  // Hidden again as soon as a title is typed.
  const showTitleError = Boolean(titleError) && !draft.jobTitle.trim();
  const showUrlError = Boolean(urlError) && Boolean(normalizeApplicationUrl(draft.applicationUrl).error);

  function updateDraft<Key extends keyof ApplicationDraft>(
    key: Key,
    value: ApplicationDraft[Key],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="grid gap-6">
      <FormSection id="edit-section-role" title="Role">
        <Field label="Job title" required>
          <input
            aria-describedby={showTitleError ? "edit-job-title-error" : undefined}
            aria-invalid={showTitleError ? "true" : "false"}
            className="field-control"
            onChange={(event) => updateDraft("jobTitle", event.target.value)}
            required
            value={draft.jobTitle}
          />
          {showTitleError ? (
            <p className="mt-1 text-xs font-medium text-destructive" id="edit-job-title-error">
              {titleError}
            </p>
          ) : null}
        </Field>
        <Field label="Company">
          <input
            className="field-control"
            onChange={(event) => updateDraft("company", event.target.value)}
            value={draft.company}
          />
        </Field>
        <Field label="Status">
          <select
            className="field-control"
            onChange={(event) =>
              updateDraft("status", event.target.value as ApplicationStatus)
            }
            value={draft.status}
          >
            {APPLICATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </Field>
        {draft.status === "Offered" ? (
          <Field label="Offer deadline">
            <input
              className="field-control"
              onChange={(event) =>
                updateDraft("offerDeadline", event.target.value)
              }
              type="datetime-local"
              value={draft.offerDeadline}
            />
          </Field>
        ) : null}
        <Field className="md:col-span-2" label="Job description">
          <textarea
            className="field-control min-h-32 resize-y"
            onChange={(event) => updateDraft("jobDescription", event.target.value)}
            value={draft.jobDescription}
          />
        </Field>
      </FormSection>
      <FormSection id="edit-section-application" title="Application">
        <DateField
          label="Applied date"
          name="dateApplied"
          draft={draft}
          setDraft={setDraft}
        />
        <Field label="Application URL">
          <input
            aria-describedby={showUrlError ? "edit-application-url-error" : undefined}
            aria-invalid={showUrlError ? "true" : "false"}
            className="field-control"
            id="edit-application-url"
            inputMode="url"
            onChange={(event) => updateDraft("applicationUrl", event.target.value)}
            type="text"
            value={draft.applicationUrl}
          />
          {showUrlError ? (
            <p className="mt-1 text-xs font-medium text-destructive" id="edit-application-url-error">
              {urlError}
            </p>
          ) : null}
        </Field>
        <Field label="Source">
          <select
            className="field-control"
            onChange={(event) => updateDraft("source", event.target.value)}
            value={draft.source}
          >
            <option value=""></option>
            {APPLICATION_SOURCES.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <input
            className="field-control"
            onChange={(event) => updateDraft("location", event.target.value)}
            value={draft.location}
          />
        </Field>
        <Field label="Work mode">
          <select
            className="field-control"
            onChange={(event) => updateDraft("workMode", event.target.value as WorkMode)}
            value={draft.workMode}
          >
            <option value="unknown">Unknown</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">Onsite</option>
          </select>
        </Field>
        <Field label="Job type">
          <select
            className="field-control"
            onChange={(event) => updateDraft("jobType", event.target.value as JobType)}
            value={draft.jobType}
          >
            <option value="internship">Internship</option>
            <option value="part-time">Part-time</option>
            <option value="full-time">Full-time</option>
            <option value="contract">Contract</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <DateField
          label="Role start date"
          name="roleStartDate"
          draft={draft}
          setDraft={setDraft}
        />
        <DateField
          label="Role end date"
          name="roleEndDate"
          draft={draft}
          setDraft={setDraft}
        />
      </FormSection>
      <FormSection id="edit-section-documents" title="Documents">
        <div className="grid gap-4 md:col-span-2 md:grid-cols-2">
          <div>
            <Field label="Resume">
              <select
                className="field-control"
                onChange={(event) => updateDraft("resumeId", event.target.value)}
                value={draft.resumeId}
              >
                <option value="">Unassigned</option>
                {resumes.map((resume) => (
                  <option key={resume.id} value={resume.id}>
                    {resume.displayName}
                  </option>
                ))}
              </select>
            </Field>
            <div className="mt-3 rounded-lg border border-border bg-surface-raised p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Upload aria-hidden="true" size={16} />
                Upload new resume
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <input
                  aria-label="Resume file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="field-control md:col-span-2"
                  onChange={(event) =>
                    setResumeUploadFile(event.target.files?.[0] ?? null)
                  }
                  type="file"
                />
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-foreground">
                    Display name
                  </span>
                  <input
                    className="field-control"
                    onChange={(event) =>
                      updateDraft("resumeUploadName", event.target.value)
                    }
                    type="text"
                    value={draft.resumeUploadName}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-foreground">
                    Version label
                  </span>
                  <input
                    className="field-control"
                    onChange={(event) =>
                      updateDraft("resumeUploadVersion", event.target.value)
                    }
                    type="text"
                    value={draft.resumeUploadVersion}
                  />
                </label>
              </div>
              {resumeUploadError ? (
                <p className="mt-2 text-xs font-medium text-destructive">
                  {resumeUploadError}
                </p>
              ) : null}
            </div>
          </div>
          <div>
            <Field label="Cover letter">
              <select
                className="field-control"
                onChange={(event) => updateDraft("coverLetterId", event.target.value)}
                value={draft.coverLetterId}
              >
                <option value="">Unassigned</option>
                {coverLetters.map((coverLetter) => (
                  <option key={coverLetter.id} value={coverLetter.id}>
                    {coverLetter.displayName}
                  </option>
                ))}
              </select>
            </Field>
            <div className="mt-3 rounded-lg border border-border bg-surface-raised p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Upload aria-hidden="true" size={16} />
                Upload new cover letter
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <input
                  aria-label="Cover letter file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="field-control md:col-span-2"
                  onChange={(event) =>
                    setCoverLetterUploadFile(event.target.files?.[0] ?? null)
                  }
                  type="file"
                />
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-foreground">
                    Display name
                  </span>
                  <input
                    className="field-control"
                    onChange={(event) =>
                      updateDraft("coverLetterUploadName", event.target.value)
                    }
                    type="text"
                    value={draft.coverLetterUploadName}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-foreground">
                    Version label
                  </span>
                  <input
                    className="field-control"
                    onChange={(event) =>
                      updateDraft("coverLetterUploadVersion", event.target.value)
                    }
                    type="text"
                    value={draft.coverLetterUploadVersion}
                  />
                </label>
              </div>
              {coverLetterUploadError ? (
                <p className="mt-2 text-xs font-medium text-destructive">
                  {coverLetterUploadError}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </FormSection>
      <FormSection id="edit-section-follow-up" title="Follow-up">
        <section className="rounded-lg border border-border bg-surface-raised p-4 md:col-span-2">
          <h4 className="mb-3 text-sm font-semibold text-foreground">
            Schedule
          </h4>
          <FollowUpScheduleControls
            date={draft.followUpDate}
            error={followUpError}
            onDateChange={(value) => {
              onFollowUpChange();
              updateDraft("followUpDate", value);
            }}
            onRequirementChange={(value) => {
              onFollowUpChange();
              updateDraft("followUpNeeded", value === "compulsory");
            }}
            requirement={draft.followUpNeeded ? "compulsory" : "optional"}
          />
        </section>
        <section className="rounded-lg border border-border bg-surface-raised p-4 md:col-span-2">
          <h4 className="mb-3 text-sm font-semibold text-foreground">
            Auto-reset
          </h4>
          <FollowUpAutoResetControls
            defaultPromptDays={7}
            enabled={draft.followUpAutoResetEnabled}
            error={followUpAutoResetError}
            onEnabledChange={(value) => {
              onFollowUpAutoResetChange();
              updateDraft("followUpAutoResetEnabled", value);
            }}
            onPromptDaysChange={(value) => {
              onFollowUpAutoResetChange();
              updateDraft("followUpPromptDays", value);
            }}
            promptDays={draft.followUpPromptDays}
          />
        </section>
      </FormSection>
      <FormSection id="edit-section-other" title="Other">
        <Field label="Priority">
          <select
            className="field-control"
            onChange={(event) =>
              updateDraft("priority", event.target.value as Priority)
            }
            value={draft.priority}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </Field>
        <Field label="Salary / Pay">
          <input
            className="field-control"
            onChange={(event) => updateDraft("salary", event.target.value)}
            type="text"
            value={draft.salary}
          />
        </Field>
        <Field className="md:col-span-2" label="Notes">
          <textarea
            className="field-control min-h-28 resize-y"
            onChange={(event) => updateDraft("notes", event.target.value)}
            value={draft.notes}
          />
        </Field>
      </FormSection>
    </div>
  );
}

function DateField({
  draft,
  label,
  name,
  setDraft,
}: {
  draft: ApplicationDraft;
  label: string;
  name: "dateApplied" | "roleStartDate" | "roleEndDate" | "followUpDate";
  setDraft: React.Dispatch<React.SetStateAction<ApplicationDraft>>;
}) {
  return (
    <Field label={label}>
      <input
        className="field-control"
        onChange={(event) =>
          setDraft((current) => ({ ...current, [name]: event.target.value }))
        }
        type="date"
        value={draft[name]}
      />
    </Field>
  );
}

function InfoTile({
  children,
  className = "",
  label,
}: {
  children: React.ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <div className={`rounded-lg border border-border px-3 py-3 ${className}`}>
      <p className="text-xs font-semibold uppercase text-muted">{label}</p>
      <div className="mt-2 text-sm font-medium text-foreground">
        {children}
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-muted">{label}</p>
      <p
        aria-label={value ? undefined : "No value"}
        className="mt-1 min-h-5 text-sm text-foreground"
      >
        {value ?? ""}
      </p>
    </div>
  );
}

function ResumeDetail({
  error,
  isWorking,
  onDownload,
  onPreview,
  resume,
}: {
  error: string;
  isWorking: boolean;
  onDownload: (resume: ResumeMetadata) => Promise<void>;
  onPreview: (resume: ResumeMetadata) => Promise<void>;
  resume?: ResumeMetadata;
}) {
  return (
    <DocumentDetail
      document={resume}
      error={error}
      isWorking={isWorking}
      label="Resume"
      onDownload={onDownload}
      onPreview={onPreview}
    />
  );
}

function DocumentDetail({
  document,
  error,
  isWorking,
  label,
  onDownload,
  onPreview,
}: {
  document?: ResumeMetadata;
  error: string;
  isWorking: boolean;
  label: string;
  onDownload: (document: ResumeMetadata) => Promise<void>;
  onPreview: (document: ResumeMetadata) => Promise<void>;
}) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-muted">{label}</p>
      {document ? (
        <>
          <p className="mt-1 truncate text-sm text-foreground">
            {document.displayName} / {document.originalFileName}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <DetailActionButton
              disabled={isWorking}
              onClick={() => void onPreview(document)}
            >
              <Eye aria-hidden="true" size={16} />
              {isWorking ? "Opening…" : "Preview"}
            </DetailActionButton>
            <DetailActionButton
              disabled={isWorking}
              onClick={() => void onDownload(document)}
            >
              <Download aria-hidden="true" size={16} />
              Download
            </DetailActionButton>
          </div>
          {error ? (
            <p className="mt-2 text-sm font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">Unassigned</p>
      )}
    </div>
  );
}

// The outlined section button, as on Add interview and Add assessment.
const SECTION_ACTION_CLASS =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:min-h-11";

// Notes change more often than anything else, so they edit in place instead of
// through the full Edit form. Only notes are sent on save.
function NotesSection({
  application,
  onEditingChange,
  onUpdate,
}: {
  application: Application;
  onEditingChange: (state: InlineEditorState) => void;
  onUpdate: ApplicationDetailPanelProps["onUpdate"];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [editBase, setEditBase] = useState<Application | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [isDiscardWarningOpen, setIsDiscardWarningOpen] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const editorState = getInlineEditorState(draft, editBase?.notes ?? "", isSaving);

  useEffect(() => {
    onEditingChange(editorState);
    return () => onEditingChange("closed");
  }, [editorState, onEditingChange]);

  useEffect(() => {
    if (draft === null && returnFocus.current) {
      returnFocus.current = false;
      editButtonRef.current?.focus();
    }
  }, [draft]);

  const isDirty = draft !== null && draft !== (editBase?.notes ?? "");

  function close() {
    returnFocus.current = true;
    setIsDiscardWarningOpen(false);
    setError("");
    setDraft(null);
  }

  function requestCancel() {
    if (isSaving) return;
    if (isDirty) setIsDiscardWarningOpen(true);
    else close();
  }

  async function save() {
    if (draft === null || !editBase) return;
    if (!isDirty) {
      close();
      return;
    }

    setIsSaving(true);
    setError("");
    const result = await onUpdate(
      application.id,
      { notes: trimOptional(draft) },
      undefined,
      undefined,
      editBase,
    );
    setIsSaving(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    close();
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground" id="notes-heading">
          Notes
        </h3>
        {draft === null && !application.archivedAt ? (
          <button
            className={SECTION_ACTION_CLASS}
            onClick={() => {
              setEditBase(structuredClone(application));
              setDraft(application.notes ?? "");
              setError("");
            }}
            ref={editButtonRef}
            type="button"
          >
            <Pencil aria-hidden="true" size={16} />
            Edit notes
          </button>
        ) : null}
      </div>
      {draft === null ? (
        <p className="mt-2 whitespace-pre-wrap rounded-lg border border-border bg-surface-raised px-3 py-3 text-sm leading-6 text-foreground">
          {application.notes ? <LinkifiedText text={application.notes} /> : ""}
        </p>
      ) : (
        <div className="mt-2 space-y-3">
          <textarea
            aria-labelledby="notes-heading"
            autoFocus
            className="field-control min-h-28 resize-y"
            disabled={isSaving}
            onChange={(event) => setDraft(event.target.value)}
            value={draft}
          />
          {error ? (
            <p className="text-sm font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:min-h-11"
              disabled={isSaving}
              onClick={requestCancel}
              type="button"
            >
              Cancel
            </button>
            <button
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 max-md:min-h-11"
              disabled={isSaving}
              onClick={save}
              type="button"
            >
              {isSaving ? "Saving…" : "Save notes"}
            </button>
          </div>
        </div>
      )}
      {isDiscardWarningOpen ? (
        <UnsavedChangesDialog
          body="Discard your changes to the notes?"
          onCancel={() => setIsDiscardWarningOpen(false)}
          onConfirm={close}
        />
      ) : null}
    </section>
  );
}

function TextBlock({ label, value }: { label: string; value?: string }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-foreground">{label}</h3>
      <p className="mt-2 whitespace-pre-wrap rounded-lg border border-border bg-surface-raised px-3 py-3 text-sm leading-6 text-foreground">
        {value ? <LinkifiedText text={value} /> : ""}
      </p>
    </section>
  );
}

function formatInterviewSummary(application: Application) {
  const details = [
    application.interviewRound
      ? `Round ${application.interviewRound}`
      : undefined,
    application.interviewDateTime
      ? formatDateTime(application.interviewDateTime)
      : undefined,
    getInterviewTypeLabel(application.interviewType),
  ].filter(Boolean);

  return details.length > 0 ? details.join(" / ") : "Not scheduled";
}

function Field({
  children,
  className = "",
  label,
  required = false,
}: {
  children: React.ReactNode;
  className?: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 flex items-center gap-1 text-sm font-medium text-foreground">
        {label}
        {required ? <span className="text-destructive">*</span> : null}
      </span>
      {children}
    </label>
  );
}

type ApplicationDraft = ReturnType<typeof toDraft>;

function toDraft(application: Application) {
  return {
    company: application.company,
    jobTitle: application.jobTitle,
    jobDescription: application.jobDescription,
    status: application.status,
    location: application.location ?? "",
    workMode: application.workMode,
    jobType: application.jobType,
    source: application.source ?? "",
    applicationUrl: application.applicationUrl ?? "",
    dateApplied: application.dateApplied ?? "",
    roleStartDate: application.roleStartDate ?? "",
    roleEndDate: application.roleEndDate ?? "",
    followUpNeeded: application.followUpNeeded,
    followUpDate: application.followUpDate ?? "",
    followUpAutoResetEnabled: application.followUpAutoResetEnabled ?? false,
    followUpPromptDays: String(application.followUpPromptDays ?? ""),
    offerDeadline: toDateTimeLocal(application.offerDeadline),
    priority: application.priority,
    resumeId: application.resumeId ?? "",
    resumeUploadName: "",
    resumeUploadVersion: "",
    coverLetterId: application.coverLetterId ?? "",
    coverLetterUploadName: "",
    coverLetterUploadVersion: "",
    coverLetterVersion: application.coverLetterVersion ?? "",
    salary: application.salary ?? "",
    notes: application.notes ?? "",
  };
}

// Keep the edit's original baseline even when the parent receives a newer record.
// Unchanged form fields must not become writes merely because a draft is old.
export function applicationDraftToUpdate(
  draft: ApplicationDraft,
  original: Application,
): ApplicationUpdate {
  const update: ApplicationUpdate = {
    company: draft.company.trim(),
    jobTitle: draft.jobTitle.trim() || original.jobTitle,
    jobDescription: draft.jobDescription.trim(),
    status: draft.status,
    location: trimOptional(draft.location),
    workMode: draft.workMode,
    jobType: draft.jobType,
    source: trimOptional(draft.source),
    applicationUrl: normalizeApplicationUrl(draft.applicationUrl).url ?? trimOptional(draft.applicationUrl),
    dateApplied: trimOptional(draft.dateApplied),
    roleStartDate: trimOptional(draft.roleStartDate),
    roleEndDate: trimOptional(draft.roleEndDate),
    followUpNeeded: draft.followUpNeeded,
    followUpDate: trimOptional(draft.followUpDate),
    followUpAutoResetEnabled: draft.followUpAutoResetEnabled,
    followUpPromptDays: normalizeFollowUpPromptDays(draft.followUpPromptDays) ?? 7,
    offerDeadline:
      draft.status === "Offered"
        ? trimOptional(draft.offerDeadline)
        : original.offerDeadline,
    priority: draft.priority,
    resumeId: trimOptional(draft.resumeId),
    coverLetterId: trimOptional(draft.coverLetterId),
    coverLetterVersion: trimOptional(draft.coverLetterVersion),
    salary: trimOptional(draft.salary),
    notes: trimOptional(draft.notes),
  };
  const changes = changedDraftFields(draft, toDraft(original), update);
  if (draft.status !== "Offered") delete changes.offerDeadline;
  return changes;
}

function toDateTimeLocal(value?: string) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 16);
  }

  const pad = (part: number) => String(part).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isDraftDirty(draft: ApplicationDraft, application: Application) {
  return JSON.stringify(draft) !== JSON.stringify(toDraft(application));
}

function trimOptional(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function findApplicationFocusTarget(applicationId: string) {
  return (
    firstVisible(`[data-application-id="${CSS.escape(applicationId)}"]`) ??
    firstVisible('input[type="search"]')
  );
}
