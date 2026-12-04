import { confirmAction } from "../../components/AppDialogs";
import { MapPin, Upload, X } from "lucide-react";
import { useState } from "react";
import {
  APPLICATION_STATUSES,
  INTERVIEW_MODE_OPTIONS,
  INTERVIEW_TYPE_OPTIONS,
} from "../../lib/constants";
import {
  APPLICATION_SOURCES,
  createDateStamp,
  DEFAULT_APPLICATION_STATUS,
} from "../../lib/domain";
import {
  isAssessmentStage,
  shouldShowProctored,
} from "../../lib/interviews";
import {
  type FollowUpRequirement,
  normalizeFollowUpPromptDays,
  validateFollowUpAutoReset,
  validateFollowUpSchedule,
} from "../../lib/followUps";
import { UnsavedChangesDialog } from "../../components/UnsavedChangesDialog";
import { getMeetingPlatformName } from "../../lib/meetingPlatforms";
import { NativeModal } from "../../components/NativeModal";
import { usePhoneLayout } from "../../hooks/usePhoneLayout";
import { useVisibleViewportStyle } from "../../hooks/useVisibleViewport";
import {
  type DuplicateApplicationMatch,
  findDuplicateApplication,
  validateInterviewRound,
} from "./applicationForm";
import type {
  ApplicationInput,
  MutationResult,
  PendingResumeUpload,
} from "../../store/useTrackerStore";
import type {
  ApplicationStatus,
  Application,
  CoverLetterMetadata,
  JobType,
  Priority,
  ResumeMetadata,
  WorkMode,
} from "../../types/application";
import {
  FollowUpAutoResetControls,
  FollowUpScheduleControls,
} from "./FollowUpControls";
import { Field } from "./Field";
import { FormSection } from "./FormSection";
import { normalizeApplicationUrl } from "../../lib/urls";
import { trimOptional } from "../../lib/editIntent";
import { InterviewDeadlineFields } from "./InterviewDeadlineFields";

interface AddApplicationModalProps {
  applications: Application[];
  defaultFollowUpPromptDays: number;
  isOpen: boolean;
  onClose: () => void;
  onCreate: (
    input: ApplicationInput,
    pendingResume?: PendingResumeUpload,
    pendingCoverLetter?: PendingResumeUpload,
  ) => Promise<MutationResult<Application>>;
  coverLetters: CoverLetterMetadata[];
  /** Location the quick-fill button sets; the button is hidden when absent. */
  quickLocation?: string;
  resumes: ResumeMetadata[];
}

interface AddApplicationFormState {
  company: string;
  jobTitle: string;
  jobDescription: string;
  status: ApplicationStatus | "";
  location: string;
  workMode: WorkMode;
  jobType: JobType;
  source: string;
  applicationUrl: string;
  dateApplied: string;
  roleStartDate: string;
  roleEndDate: string;
  followUpNeeded: boolean;
  followUpDate: string;
  followUpAutoResetEnabled: boolean;
  followUpPromptDays: string;
  interviewRound: string;
  interviewDateTime: string;
  interviewType: ApplicationInput["interviewType"];
  interviewMode: ApplicationInput["interviewMode"];
  interviewLocation: string;
  interviewMeetingUrl: string;
  interviewPlatform: string;
  interviewProctored: boolean;
  interviewDeadline: string;
  interviewDeadlineReceivedAt: string;
  offerDeadline: string;
  priority: Priority;
  resumeId: string;
  resumeUploadName: string;
  resumeUploadVersion: string;
  coverLetterId: string;
  coverLetterUploadName: string;
  coverLetterUploadVersion: string;
  coverLetterVersion: string;
  salary: string;
  notes: string;
}

function createInitialFormState(): AddApplicationFormState {
  return {
    company: "",
    jobTitle: "",
    jobDescription: "",
    status: DEFAULT_APPLICATION_STATUS,
    location: "",
    workMode: "unknown",
    jobType: "internship",
    source: "",
    applicationUrl: "",
    dateApplied: createDateStamp(),
    roleStartDate: "",
    roleEndDate: "",
    followUpNeeded: false,
    followUpDate: "",
    followUpAutoResetEnabled: false,
    followUpPromptDays: "",
    interviewRound: "1",
    interviewDateTime: "",
    interviewType: "unknown",
    interviewMode: "unknown",
    interviewLocation: "",
    interviewMeetingUrl: "",
    interviewPlatform: "",
    interviewProctored: false,
    interviewDeadline: "",
    interviewDeadlineReceivedAt: "",
    offerDeadline: "",
    priority: "medium",
    resumeId: "",
    resumeUploadName: "",
    resumeUploadVersion: "",
    coverLetterId: "",
    coverLetterUploadName: "",
    coverLetterUploadVersion: "",
    coverLetterVersion: "",
    salary: "",
    notes: "",
  };
}

export function AddApplicationModal({
  applications,
  coverLetters,
  defaultFollowUpPromptDays,
  isOpen,
  onClose,
  onCreate,
  quickLocation,
  resumes,
}: AddApplicationModalProps) {
  const [cleanForm, setCleanForm] = useState<AddApplicationFormState>(() =>
    createInitialFormState(),
  );
  const [form, setForm] = useState<AddApplicationFormState>(cleanForm);
  const visibleViewportStyle = useVisibleViewportStyle(usePhoneLayout());
  const [isDiscardWarningOpen, setIsDiscardWarningOpen] = useState(false);
  const [resumeUploadFile, setResumeUploadFile] = useState<File | null>(null);
  const [coverLetterUploadFile, setCoverLetterUploadFile] =
    useState<File | null>(null);
  const [coverLetterUploadError, setCoverLetterUploadError] = useState("");
  const [resumeUploadError, setResumeUploadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [titleError, setTitleError] = useState("");
  const [urlError, setUrlError] = useState("");
  // Shown in the footer beside Save: the form scrolls, so an error inside it can be out of view.
  const [saveError, setSaveError] = useState("");
  const [followUpError, setFollowUpError] = useState("");
  const [followUpAutoResetError, setFollowUpAutoResetError] = useState("");
  const [interviewRoundError, setInterviewRoundError] = useState("");
  const [duplicateMatch, setDuplicateMatch] =
    useState<DuplicateApplicationMatch | null>(null);


  if (!isOpen) {
    return null;
  }

  function updateForm<Key extends keyof AddApplicationFormState>(
    key: Key,
    value: AddApplicationFormState[Key],
  ) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "interviewMeetingUrl" && !current.interviewPlatform.trim()) {
        next.interviewPlatform =
          getMeetingPlatformName(next.interviewMeetingUrl) ?? current.interviewPlatform;
      }
      return next;
    });
    if (key === "jobTitle") {
      setTitleError("");
    }
    if (key === "applicationUrl") {
      setUrlError("");
    }
    if (key === "interviewRound") {
      setInterviewRoundError("");
    }
    if (key === "followUpDate" || key === "followUpNeeded") {
      setFollowUpError("");
    }
    if (
      key === "followUpAutoResetEnabled" ||
      key === "followUpPromptDays"
    ) {
      setFollowUpAutoResetError("");
    }
  }

  function requestClose() {
    if (isSaving) {
      return;
    }

    if (isFormDirty(form, cleanForm) || resumeUploadFile || coverLetterUploadFile) {
      setIsDiscardWarningOpen(true);
      return;
    }

    closeModal();
  }

  function closeModal() {
    setDuplicateMatch(null);
    setTitleError("");
    setUrlError("");
    setSaveError("");
    setFollowUpError("");
    setFollowUpAutoResetError("");
    setInterviewRoundError("");
    setResumeUploadError("");
    setCoverLetterUploadError("");
    onClose();
  }

  function discardAndClose() {
    resetForm();
    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setIsDiscardWarningOpen(false);
    setDuplicateMatch(null);
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setTitleError("");
    setUrlError("");
    setSaveError("");
    setFollowUpError("");
    setFollowUpAutoResetError("");
    setInterviewRoundError("");
    onClose();
  }

  function resetForm() {
    const nextForm = createInitialFormState();

    setCleanForm(nextForm);
    setForm(nextForm);
  }

  function updateInterviewDeadlineFields(value: {
    deadline: string;
    receivedAt: string;
  }) {
    setForm((current) => ({
      ...current,
      interviewDeadline: value.deadline,
      interviewDeadlineReceivedAt: value.receivedAt,
    }));
  }

  function updateInterviewType(value: AddApplicationFormState["interviewType"]) {
    setForm((current) => ({
      ...current,
      interviewProctored: isAssessmentStage(value ?? "unknown")
        ? current.interviewProctored
        : false,
      interviewType: value,
    }));
  }

  function updateInterviewMode(value: AddApplicationFormState["interviewMode"]) {
    setForm((current) => ({
      ...current,
      interviewMode: value,
    }));
  }


  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await saveApplication(false);
  }

  async function saveApplication(
    skipDuplicateCheck: boolean,
    skipRoundWarning = false,
  ) {
    const trimmedTitle = form.jobTitle.trim();

    if (!trimmedTitle) {
      setTitleError("Job Title is required.");
      document.getElementById("add-job-title")?.focus();
      return;
    }

    const applicationUrl = normalizeApplicationUrl(form.applicationUrl);
    if (applicationUrl.error) {
      setUrlError(applicationUrl.error);
      document.getElementById("add-application-url")?.focus();
      return;
    }

    const followUpRequirement: FollowUpRequirement = form.followUpNeeded
      ? "compulsory"
      : "optional";
    const followUpValidationError = validateFollowUpSchedule(
      followUpRequirement,
      form.followUpDate,
    );

    if (followUpValidationError) {
      setFollowUpError(followUpValidationError);
      return;
    }

    setFollowUpError("");

    const followUpAutoResetValidationError = validateFollowUpAutoReset(
      form.followUpAutoResetEnabled,
      form.followUpPromptDays,
      defaultFollowUpPromptDays,
    );

    if (followUpAutoResetValidationError) {
      setFollowUpAutoResetError(followUpAutoResetValidationError);
      return;
    }

    setFollowUpAutoResetError("");
    const followUpPromptDays =
      normalizeFollowUpPromptDays(
        form.followUpPromptDays,
        defaultFollowUpPromptDays,
      ) ?? defaultFollowUpPromptDays;

    const isInterviewing = form.status === "Interviewing";
    const roundValidation = validateInterviewRound(
      isInterviewing ? form.interviewRound : "",
    );

    if (roundValidation.error) {
      setInterviewRoundError(roundValidation.error);
      return;
    }

    setInterviewRoundError("");

    if (
      !skipRoundWarning &&
      roundValidation.warnings.length > 0 &&
      !(await confirmAction({
        body: roundValidation.warnings.join("\n"),
        confirmLabel: "Save anyway",
        confirmTone: "primary",
        title: "Save this round anyway?",
      }))
    ) {
      return;
    }

    const input: ApplicationInput = {
      company: trimOptional(form.company) ?? "",
      jobTitle: trimmedTitle,
      jobDescription: trimOptional(form.jobDescription) ?? "",
      status: form.status || DEFAULT_APPLICATION_STATUS,
      location: trimOptional(form.location),
      workMode: form.workMode,
      jobType: form.jobType,
      source: trimOptional(form.source),
      applicationUrl: applicationUrl.url,
      dateApplied: trimOptional(form.dateApplied),
      roleStartDate: trimOptional(form.roleStartDate),
      roleEndDate: trimOptional(form.roleEndDate),
      followUpNeeded: form.followUpNeeded,
      followUpDate: trimOptional(form.followUpDate),
      followUpAutoResetEnabled: form.followUpAutoResetEnabled,
      followUpPromptDays,
      interviewRound: isInterviewing ? roundValidation.round : undefined,
      interviewDateTime: isInterviewing
        ? trimOptional(form.interviewDateTime)
        : undefined,
      interviewType: isInterviewing ? form.interviewType : undefined,
      interviewMode: isInterviewing ? form.interviewMode : undefined,
      interviewLocation: isInterviewing
        ? trimOptional(form.interviewLocation)
        : undefined,
      interviewMeetingUrl: isInterviewing
        ? trimOptional(form.interviewMeetingUrl)
        : undefined,
      interviewPlatform: isInterviewing
        ? trimOptional(form.interviewPlatform)
        : undefined,
      interviewProctored: isInterviewing ? form.interviewProctored : false,
      interviewDeadline: isInterviewing
        ? trimOptional(form.interviewDeadline)
        : undefined,
      interviewDeadlineEntryMode: isInterviewing
        ? "exact"
        : undefined,
      interviewDeadlineReceivedAt: isInterviewing
        ? trimOptional(form.interviewDeadlineReceivedAt)
        : undefined,
      offerDeadline:
        form.status === "Offered"
          ? trimOptional(form.offerDeadline)
          : undefined,
      priority: form.priority,
      resumeId: trimOptional(form.resumeId),
      coverLetterId: trimOptional(form.coverLetterId),
      coverLetterVersion: trimOptional(form.coverLetterVersion),
      salary: trimOptional(form.salary),
      notes: trimOptional(form.notes),
    };

    if (!skipDuplicateCheck) {
      const duplicate = findDuplicateApplication(applications, input);

      if (duplicate) {
        setDuplicateMatch(duplicate);
        return;
      }
    }

    setDuplicateMatch(null);
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setSaveError("");
    setIsSaving(true);
    const result = await onCreate(
      input,
      resumeUploadFile
        ? {
            file: resumeUploadFile,
            options: {
              displayName: form.resumeUploadName,
              markAsUsed: true,
              versionLabel: form.resumeUploadVersion,
            },
          }
        : undefined,
      coverLetterUploadFile
        ? {
            file: coverLetterUploadFile,
            options: {
              displayName: form.coverLetterUploadName,
              markAsUsed: true,
              versionLabel: form.coverLetterUploadVersion,
            },
          }
        : undefined,
    );
    setIsSaving(false);

    if (!result.ok) {
      setSaveError(result.error);
      if (resumeUploadFile) setResumeUploadError(result.error);
      if (coverLetterUploadFile) setCoverLetterUploadError(result.error);
      return;
    }

    resetForm();
    setResumeUploadFile(null);
    setCoverLetterUploadFile(null);
    setResumeUploadError("");
    setCoverLetterUploadError("");
    setTitleError("");
    setUrlError("");
    setSaveError("");
    setFollowUpError("");
    setFollowUpAutoResetError("");
    onClose();
  }

  return (
    <NativeModal
      labelledBy="add-application-title"
      onRequestClose={requestClose}
      className="add-application-dialog modal-overlay fixed inset-0 z-50 flex items-center justify-center p-0 max-md:items-start md:p-4"
    >
      {/* Phones fill the screen, sized to what the keyboard leaves visible. */}
      <div
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-surface shadow-popover max-md:h-full max-md:max-h-none max-md:rounded-none"
        style={visibleViewportStyle}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6 md:py-4">
          <h2
            className="text-lg font-semibold text-foreground"
            id="add-application-title"
          >
            Add job
          </h2>
          <button
            className="icon-button"
            disabled={isSaving}
            onClick={requestClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
            <span className="sr-only">Close</span>
          </button>
        </div>

        <form
          className="overflow-y-auto overscroll-contain px-4 py-5 sm:px-6"
          id="add-application-form"
          onSubmit={handleSubmit}
        >
          <p className="mb-4 text-xs text-muted">
            <span className="text-destructive">*</span> Required
          </p>
          <div className="grid gap-6">
            <FormSection id="add-section-role" title="Role">
              <Field label="Job title" required>
                <input
                  data-initial-focus
                  aria-describedby={titleError ? "job-title-error" : undefined}
                  aria-invalid={titleError ? "true" : "false"}
                  aria-required="true"
                  className="field-control"
                  id="add-job-title"
                  onChange={(event) => updateForm("jobTitle", event.target.value)}
                  type="text"
                  value={form.jobTitle}
                />
                {titleError ? (
                  <p className="mt-1 text-xs font-medium text-destructive" id="job-title-error">
                    {titleError}
                  </p>
                ) : null}
              </Field>

              <Field label="Company">
                <input
                  className="field-control"
                  onChange={(event) => updateForm("company", event.target.value)}
                  type="text"
                  value={form.company}
                />
              </Field>

              <Field htmlFor="add-status" label="Status">
                <select
                  id="add-status"
                  className="field-control"
                  onChange={(event) =>
                    updateForm("status", event.target.value as ApplicationStatus | "")
                  }
                  value={form.status}
                >
                  {APPLICATION_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </Field>

              {form.status === "Offered" ? (
                <Field label="Offer deadline">
                  <input
                    className="field-control"
                    onChange={(event) =>
                      updateForm("offerDeadline", event.target.value)
                    }
                    type="datetime-local"
                    value={form.offerDeadline}
                  />
                </Field>
              ) : null}

              {form.status === "Online Assessment" ? (
                <p className="text-sm text-muted md:col-span-2">
                  Add individual assessments in the job’s Assessments section
                  after saving.
                </p>
              ) : null}
              {form.status === "Interviewing" ? (
                <section
                  aria-labelledby="initial-interview-details-heading"
                  className="grid gap-4 rounded-lg border border-border bg-surface-raised p-4 md:col-span-2 md:grid-cols-2"
                >
                  <h4
                    className="text-sm font-semibold text-foreground md:col-span-2"
                    id="initial-interview-details-heading"
                  >
                    Interview or assessment details
                  </h4>

                  <Field label="Round number">
                    <input
                      aria-describedby={
                        interviewRoundError ? "interview-round-error" : undefined
                      }
                      aria-invalid={interviewRoundError ? "true" : "false"}
                      className="field-control"
                      min="1"
                      onChange={(event) =>
                        updateForm("interviewRound", event.target.value)
                      }
                      step="1"
                      type="number"
                      value={form.interviewRound}
                    />
                    {interviewRoundError ? (
                      <p
                        className="mt-1 text-xs font-medium text-destructive"
                        id="interview-round-error"
                      >
                        {interviewRoundError}
                      </p>
                    ) : null}
                  </Field>

                  <Field label="Scheduled date/time">
                    <input
                      className="field-control"
                      onChange={(event) =>
                        updateForm("interviewDateTime", event.target.value)
                      }
                      type="datetime-local"
                      value={form.interviewDateTime}
                    />
                  </Field>

                  <Field htmlFor="add-stage-type" label="Stage type">
                    <select
                      id="add-stage-type"
                      className="field-control"
                      onChange={(event) =>
                        updateInterviewType(
                          event.target
                            .value as AddApplicationFormState["interviewType"],
                        )
                      }
                      value={form.interviewType}
                    >
                      {INTERVIEW_TYPE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field htmlFor="add-format" label="Format">
                    <select
                      id="add-format"
                      className="field-control"
                      onChange={(event) =>
                        updateInterviewMode(
                          event.target
                            .value as AddApplicationFormState["interviewMode"],
                        )
                      }
                      value={form.interviewMode}
                    >
                      {INTERVIEW_MODE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Location or address">
                    <input
                      className="field-control"
                      onChange={(event) =>
                        updateForm("interviewLocation", event.target.value)
                      }
                      type="text"
                      value={form.interviewLocation}
                    />
                  </Field>

                  <Field label="Link">
                    <input
                      className="field-control"
                      onChange={(event) =>
                        updateForm("interviewMeetingUrl", event.target.value)
                      }
                      inputMode="url"
                      type="text"
                      value={form.interviewMeetingUrl}
                    />
                  </Field>

                  <Field label="Platform or provider">
                    <input
                      className="field-control"
                      onChange={(event) =>
                        updateForm("interviewPlatform", event.target.value)
                      }
                      type="text"
                      value={form.interviewPlatform}
                    />
                  </Field>

                  {shouldShowProctored(
                    form.interviewType ?? "unknown",
                    form.interviewProctored,
                  ) ? (
                    <label className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-3 text-sm font-medium text-foreground">
                      <input
                        checked={form.interviewProctored}
                        className="h-4 w-4 rounded border-border text-primary"
                        onChange={(event) =>
                          updateForm("interviewProctored", event.target.checked)
                        }
                        type="checkbox"
                      />
                      <span>This assessment is proctored</span>
                    </label>
                  ) : null}

                  <InterviewDeadlineFields
                    breakpoint="md"
                    deadline={form.interviewDeadline}
                    onChange={updateInterviewDeadlineFields}
                    receivedAt={form.interviewDeadlineReceivedAt}
                  />
                </section>
              ) : null}

              <Field className="md:col-span-2" label="Job description">
                <textarea
                  className="field-control min-h-28 resize-y"
                  onChange={(event) =>
                    updateForm("jobDescription", event.target.value)
                  }
                  value={form.jobDescription}
                />
              </Field>
            </FormSection>

            <FormSection id="add-section-application" title="Application">
              <Field label="Applied date">
                <input
                  className="field-control"
                  onChange={(event) =>
                    updateForm("dateApplied", event.target.value)
                  }
                  type="date"
                  value={form.dateApplied}
                />
              </Field>

              <Field label="Application URL">
                <input
                  aria-describedby={urlError ? "add-application-url-error" : undefined}
                  aria-invalid={urlError ? "true" : "false"}
                  className="field-control"
                  id="add-application-url"
                  inputMode="url"
                  onChange={(event) => updateForm("applicationUrl", event.target.value)}
                  type="text"
                  value={form.applicationUrl}
                />
                {urlError ? (
                  <p className="mt-1 text-xs font-medium text-destructive" id="add-application-url-error">
                    {urlError}
                  </p>
                ) : null}
              </Field>

              <Field htmlFor="add-source" label="Source">
                <select
                  id="add-source"
                  className="field-control"
                  onChange={(event) => updateForm("source", event.target.value)}
                  value={form.source}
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
                <div className="flex gap-2">
                  <input
                    // The quick location button sits inside this label too, so
                    // name the field explicitly rather than via the label text.
                    aria-label="Location"
                    className="field-control min-w-0 flex-1"
                    onChange={(event) =>
                      updateForm("location", event.target.value)
                    }
                    type="text"
                    value={form.location}
                  />
                  {quickLocation ? (
                    <button
                      aria-label={`Set location to ${quickLocation}`}
                      className="inline-flex h-10 max-w-[45%] shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11"
                      onClick={() => updateForm("location", quickLocation)}
                      title={`Set location to ${quickLocation}`}
                      type="button"
                    >
                      <MapPin aria-hidden="true" className="shrink-0" size={16} />
                      <span className="truncate">{quickLocation}</span>
                    </button>
                  ) : null}
                </div>
              </Field>

              <Field htmlFor="add-work-mode" label="Work mode">
                <select
                  id="add-work-mode"
                  className="field-control"
                  onChange={(event) =>
                    updateForm("workMode", event.target.value as WorkMode)
                  }
                  value={form.workMode}
                >
                  <option value="unknown">Unknown</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">Onsite</option>
                </select>
              </Field>

              <Field htmlFor="add-job-type" label="Job type">
                <select
                  id="add-job-type"
                  className="field-control"
                  onChange={(event) =>
                    updateForm("jobType", event.target.value as JobType)
                  }
                  value={form.jobType}
                >
                  <option value="internship">Internship</option>
                  <option value="part-time">Part-time</option>
                  <option value="full-time">Full-time</option>
                  <option value="contract">Contract</option>
                  <option value="other">Other</option>
                </select>
              </Field>

              <Field label="Role start date">
                <input
                  className="field-control"
                  onChange={(event) => updateForm("roleStartDate", event.target.value)}
                  type="date"
                  value={form.roleStartDate}
                />
              </Field>

              <Field label="Role end date">
                <input
                  className="field-control"
                  onChange={(event) => updateForm("roleEndDate", event.target.value)}
                  type="date"
                  value={form.roleEndDate}
                />
              </Field>
            </FormSection>

            <FormSection id="add-section-documents" title="Documents">
              <div className="grid gap-4 md:col-span-2 md:grid-cols-2">
                <div>
                  <Field htmlFor="add-resume" label="Resume">
                    <select
                      id="add-resume"
                      className="field-control"
                      onChange={(event) =>
                        updateForm("resumeId", event.target.value)
                      }
                      value={form.resumeId}
                    >
                      <option value="">No resume selected</option>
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
                            updateForm("resumeUploadName", event.target.value)
                          }
                          type="text"
                          value={form.resumeUploadName}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-foreground">
                          Version label
                        </span>
                        <input
                          className="field-control"
                          onChange={(event) =>
                            updateForm("resumeUploadVersion", event.target.value)
                          }
                          type="text"
                          value={form.resumeUploadVersion}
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
                  <Field htmlFor="add-cover-letter" label="Cover letter">
                    <select
                      id="add-cover-letter"
                      className="field-control"
                      onChange={(event) =>
                        updateForm("coverLetterId", event.target.value)
                      }
                      value={form.coverLetterId}
                    >
                      <option value="">No cover letter selected</option>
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
                            updateForm("coverLetterUploadName", event.target.value)
                          }
                          type="text"
                          value={form.coverLetterUploadName}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-foreground">
                          Version label
                        </span>
                        <input
                          className="field-control"
                          onChange={(event) =>
                            updateForm("coverLetterUploadVersion", event.target.value)
                          }
                          type="text"
                          value={form.coverLetterUploadVersion}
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

            <FormSection id="add-section-follow-up" title="Follow-up">
              <section className="rounded-lg border border-border bg-surface-raised p-4 md:col-span-2">
                <h4 className="mb-3 text-sm font-semibold text-foreground">
                  Schedule
                </h4>
                <FollowUpScheduleControls
                  date={form.followUpDate}
                  error={followUpError}
                  onDateChange={(value) => updateForm("followUpDate", value)}
                  onRequirementChange={(value) =>
                    updateForm("followUpNeeded", value === "compulsory")
                  }
                  requirement={
                    form.followUpNeeded ? "compulsory" : "optional"
                  }
                />
              </section>

              <section className="rounded-lg border border-border bg-surface-raised p-4 md:col-span-2">
                <h4 className="mb-3 text-sm font-semibold text-foreground">
                  Auto-reset
                </h4>
                <FollowUpAutoResetControls
                  defaultPromptDays={defaultFollowUpPromptDays}
                  enabled={form.followUpAutoResetEnabled}
                  error={followUpAutoResetError}
                  onEnabledChange={(value) =>
                    updateForm("followUpAutoResetEnabled", value)
                  }
                  onPromptDaysChange={(value) =>
                    updateForm("followUpPromptDays", value)
                  }
                  promptDays={form.followUpPromptDays}
                />
              </section>
            </FormSection>

            <FormSection id="add-section-other" title="Other">
              <Field htmlFor="add-priority" label="Priority">
                <select
                  id="add-priority"
                  className="field-control"
                  onChange={(event) =>
                    updateForm("priority", event.target.value as Priority)
                  }
                  value={form.priority}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </Field>

              <Field label="Salary / Pay">
                <input
                  className="field-control"
                  onChange={(event) => updateForm("salary", event.target.value)}
                  type="text"
                  value={form.salary}
                />
              </Field>

              <Field className="md:col-span-2" label="Notes">
                <textarea
                  className="field-control min-h-28 resize-y"
                  onChange={(event) => updateForm("notes", event.target.value)}
                  value={form.notes}
                />
              </Field>
            </FormSection>
          </div>
        </form>

        <div className="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-4 max-md:grid max-md:grid-cols-2 max-md:py-3 sm:px-6">
          {saveError ? (
            <p className="basis-full text-sm font-medium text-destructive max-md:col-span-2" role="alert">
              {saveError}
            </p>
          ) : null}
          <button
            className="h-10 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11"
            disabled={isSaving}
            onClick={requestClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700 max-md:h-11"
            disabled={isSaving}
            form="add-application-form"
            type="submit"
          >
            {isSaving ? "Saving..." : "Save"}
          </button>
        </div>
        {isDiscardWarningOpen ? (
          <UnsavedChangesDialog
            onCancel={() => setIsDiscardWarningOpen(false)}
            onConfirm={discardAndClose}
          />
        ) : null}
        {duplicateMatch ? (
          <DuplicateApplicationDialog
            isSaving={isSaving}
            match={duplicateMatch}
            onCancel={() => setDuplicateMatch(null)}
            onConfirm={() => void saveApplication(true, true)}
          />
        ) : null}
      </div>
    </NativeModal>
  );
}

function DuplicateApplicationDialog({
  isSaving,
  match,
  onCancel,
  onConfirm,
}: {
  isSaving: boolean;
  match: DuplicateApplicationMatch;
  onCancel: () => void;
  onConfirm: () => void;
}) {

  return (
    <NativeModal
      labelledBy="duplicate-application-title"
      onRequestClose={() => { if (!isSaving) onCancel(); }}
      className="modal-overlay fixed inset-0 z-[60] flex items-center justify-center p-4"
      role="alertdialog"
    >
      <div className="w-full max-w-md rounded-lg bg-surface p-5 shadow-popover">
        <h3
          className="text-lg font-semibold text-foreground"
          id="duplicate-application-title"
        >
          Possible duplicate application
        </h3>
        <p className="mt-2 text-sm leading-6 text-muted">
          This matches {match.application.jobTitle} at{" "}
          {match.application.company || "an unnamed company"} by{" "}
          {match.matchedBy}.
          {match.application.archivedAt
            ? " The existing entry is archived."
            : ""}
        </p>
        <p className="mt-2 text-sm text-foreground">
          Do you want to save another entry anyway?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            className="h-10 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50"
            disabled={isSaving}
            data-initial-focus
            onClick={onCancel}
            type="button"
          >
            Go back
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700"
            disabled={isSaving}
            onClick={onConfirm}
            type="button"
          >
            {isSaving ? "Saving..." : "Save anyway"}
          </button>
        </div>
      </div>
    </NativeModal>
  );
}

function isFormDirty(
  form: AddApplicationFormState,
  cleanForm: AddApplicationFormState,
) {
  return Object.entries(form).some(([key, value]) => {
    const initialValue =
      cleanForm[key as keyof AddApplicationFormState];

    return value !== initialValue;
  });
}
