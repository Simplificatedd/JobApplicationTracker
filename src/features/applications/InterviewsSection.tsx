import { DateTimeInput } from "../../components/DateTimeInput";
import { toDateTimeDraft } from "../../lib/dateTime";
import { confirmAction } from "../../components/AppDialogs";
import { LinkifiedText } from "../../components/LinkifiedText";
import { ArrowRightLeft, CalendarPlus, Download, ExternalLink, Pencil, Plus, Trash2, X } from "lucide-react";
import { buildInterviewCalendarEvent, icsFileName, toGoogleCalendarUrl, toIcs } from "../../lib/calendar";
import { downloadBlob } from "../../lib/download";
import { type Dispatch, type SetStateAction, useEffect, useId, useState } from "react";
import { useEditorFocus } from "../../hooks/useEditorFocus";
import {
  getInterviewTypeLabel,
  INTERVIEW_MODE_OPTIONS,
  INTERVIEW_TYPE_OPTIONS,
} from "../../lib/constants";
import { changedDraftFields, getInlineEditorState, trimOptional, type InlineEditorState } from "../../lib/editIntent";
import { formatDateTime } from "../../lib/format";
import {
  calculateInterviewDeadline,
  getNextInterviewRound,
  isAssessmentStage,
  shouldShowProctored,
} from "../../lib/interviews";
import { getSafeHttpUrl } from "../../lib/urls";
import { getMeetingPlatformName } from "../../lib/meetingPlatforms";
import type { MutationResult } from "../../store/useTrackerStore";
import type {
  Application,
  Assessment,
  Interview,
  InterviewInput,
  InterviewMode,
  InterviewType,
  InterviewUpdate,
} from "../../types/application";
import { validateInterviewRound } from "./applicationForm";
import { InterviewDeadlineFields } from "./InterviewDeadlineFields";
import { Field } from "./Field";

interface InterviewsSectionProps {
  onEditingChange?: (state: InlineEditorState) => void;
  onConvert: (id: string) => Promise<MutationResult<Assessment>>;
  application: Application;
  interviews: Interview[];
  onAdd: (input: InterviewInput) => Promise<MutationResult<Interview>>;
  onDelete: (id: string) => Promise<MutationResult>;
  onUpdate: (
    id: string,
    input: InterviewUpdate,
    expectedInterview?: Interview,
  ) => Promise<MutationResult<Interview>>;
}

interface InterviewDraft {
  dateTime: string;
  deadline: string;
  deadlineReceivedAt: string;
  location: string;
  meetingUrl: string;
  mode: InterviewMode;
  notes: string;
  platform: string;
  proctored: boolean;
  round: string;
  type: InterviewType;
}

type InterviewDetailsInput = Omit<InterviewInput, "applicationId">;

export function InterviewsSection({
  onEditingChange,
  onConvert,
  application,
  interviews,
  onAdd,
  onDelete,
  onUpdate,
}: InterviewsSectionProps) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<InterviewDraft | null>(null);
  const [initialDraft, setInitialDraft] = useState<InterviewDraft | null>(null);
  const [editBase, setEditBase] = useState<Interview | undefined>();
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const sortedInterviews = sortInterviewHistory(interviews);

  const editorState = getInlineEditorState(draft, initialDraft, isSaving);
  const { sectionRef, rememberOpener } = useEditorFocus(Boolean(draft), '[data-stage-add="interview"]');
  useEffect(() => {
    onEditingChange?.(editorState);
    return () => onEditingChange?.("closed");
  }, [editorState, onEditingChange]);

  function startAdding() {
    rememberOpener();
    setEditingId("new");
    const next = createDraft(undefined, getNextInterviewRound(interviews));
    setDraft(next);
    setInitialDraft(next);
    setError("");
  }

  function startEditing(interview: Interview) {
    rememberOpener();
    setEditBase(structuredClone(interview));
    setEditingId(interview.id);
    const next = createDraft(interview);
    setDraft(next);
    setInitialDraft(next);
    setError("");
  }

  function cancelEditing() {
    if (isSaving) return;
    setEditingId(null);
    setDraft(null);
    setError("");
  }

  async function saveInterview() {
    if (!draft || !editingId) return;

    setError("");
    const existingRounds = interviews
      .filter((interview) => interview.id !== editingId)
      .map((interview) => interview.round)
      .filter((round): round is number => round !== undefined);
    const roundValidation = validateInterviewRound(
      draft.round,
      existingRounds,
    );

    if (roundValidation.error) {
      setError(roundValidation.error);
      return;
    }

    if (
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

    setIsSaving(true);
    const input = toInterviewUpdate(draft, roundValidation.round);
    const result =
      editingId === "new"
        ? await onAdd({ ...input, applicationId: application.id })
        : await onUpdate(editingId, interviewDraftToUpdate(draft, editBase!), editBase);
    setIsSaving(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setEditingId(null);
    setDraft(null);
  }

  async function deleteInterview(interview: Interview) {
    const label = interview.round ? `round ${interview.round}` : "this stage";

    if (!(await confirmAction({
      body: `Delete ${label}? This cannot be undone.`,
      confirmLabel: "Delete",
      title: "Delete interview?",
    }))) return;

    setError("");
    const result = await onDelete(interview.id);

    if (!result.ok) setError(result.error);
  }

  return (
    <section ref={sectionRef}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Interviews</h3>
          <p className="mt-1 text-sm text-muted">
            Track each interview round separately.
          </p>
        </div>
        {!application.archivedAt && editingId === null ? (
          <button
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:min-h-11"
            data-stage-add="interview"
            onClick={startAdding}
            type="button"
          >
            <Plus aria-hidden="true" size={16} />
            Add interview
          </button>
        ) : null}
      </div>

      {editingId && draft ? (
        <InterviewForm
          draft={draft}
          error={error}
          isNew={editingId === "new"}
          isSaving={isSaving}
          key={editingId}
          onCancel={cancelEditing}
          onChange={setDraft}
          onSave={() => void saveInterview()}
        />
      ) : null}

      {error && !editingId ? (
        <p className="mt-3 text-sm font-medium text-destructive" role="alert">
          <LinkifiedText text={error} />
        </p>
      ) : null}

      <div className="mt-3 grid gap-3">
        {sortedInterviews.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted">
            No interviews added yet.
          </p>
        ) : (
          sortedInterviews.map((interview) => (
            <InterviewCard
              application={application}
              disabled={Boolean(draft)}
              interview={interview}
              key={interview.id}
              onConvert={async () => {
                if (
                  !(await confirmAction({
                    body: `Convert ${interview.round ? `Round ${interview.round}` : "this interview"} to an assessment? The original details will be preserved.`,
                    confirmLabel: "Convert",
                    confirmTone: "primary",
                    title: "Convert to an assessment?",
                  }))
                )
                  return;
                const result = await onConvert(interview.id);
                if (!result.ok) setError(result.error);
              }}
              onDelete={() => void deleteInterview(interview)}
              onEdit={() => startEditing(interview)}
            />
          ))
        )}
      </div>
    </section>
  );
}

function InterviewCard({
  onConvert,
  application,
  disabled,
  interview,
  onDelete,
  onEdit,
}: {
  application: Application;
  // While a draft is open: a second Edit would replace it without asking (#408).
  disabled: boolean;
  interview: Interview;
  onConvert: () => Promise<void>;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const safeMeetingUrl = getSafeHttpUrl(interview.meetingUrl);
  const calendarEvent = buildInterviewCalendarEvent(interview, application);
  const name = interview.round ? `Round ${interview.round} interview` : "interview";
  const actionClass =
    "touch-target inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 disabled:opacity-60 max-md:min-h-11";

  return (
    <article className="rounded-lg border border-border bg-surface-raised p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-foreground">
            {interview.round ? `Round ${interview.round}` : "Stage"}
          </h4>
          <p className="mt-1 text-sm text-muted">
            {getInterviewTypeLabel(interview.type)} /{" "}
            {getOptionLabel(INTERVIEW_MODE_OPTIONS, interview.mode)}
          </p>
        </div>
        {!application.archivedAt ? (
          <div className="flex shrink-0 gap-1">
            <button
              aria-label="Edit interview"
              className="icon-button disabled:opacity-60"
              disabled={disabled}
              onClick={onEdit}
              type="button"
            >
              <Pencil aria-hidden="true" size={16} />
            </button>
            <button
              aria-label="Delete interview"
              className="icon-button text-destructive disabled:opacity-60"
              disabled={disabled}
              onClick={onDelete}
              type="button"
            >
              <Trash2 aria-hidden="true" size={16} />
            </button>
          </div>
        ) : null}
      </div>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <InterviewDetail label="Scheduled" value={formatOptionalDateTime(interview.dateTime)} />
        <InterviewDetail
          label="Deadline"
          value={formatOptionalDateTime(calculateInterviewDeadline(interview))}
        />
        <InterviewDetail label="Location or address" value={interview.location} />
        <InterviewDetail label="Platform or provider" value={interview.platform} />
        {shouldShowProctored(interview.type, interview.proctored) ? (
          <InterviewDetail
            label="Proctored"
            value={interview.proctored ? "Yes" : "No"}
          />
        ) : null}
        {safeMeetingUrl ? (
          <div>
            <p className="text-xs font-semibold uppercase text-muted">Link</p>
            <a
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:text-blue-700"
              href={safeMeetingUrl}
              rel="noreferrer"
              target="_blank"
            >
              Open link <ExternalLink aria-hidden="true" size={14} />
            </a>
          </div>
        ) : (
          <InterviewDetail label="Link" />
        )}
      </div>
      {calendarEvent || !application.archivedAt ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {calendarEvent ? (
            <>
              <a
                aria-label={`Add ${name} to Google Calendar`}
                className={actionClass}
                href={toGoogleCalendarUrl(calendarEvent)}
                rel="noopener noreferrer"
                target="_blank"
              >
                <CalendarPlus aria-hidden="true" size={16} />
                Google Calendar
              </a>
              <button
                aria-label={`Download .ics for ${name}`}
                className={actionClass}
                onClick={() =>
                  downloadBlob(
                    new Blob([toIcs(calendarEvent)], { type: "text/calendar;charset=utf-8" }),
                    icsFileName(calendarEvent, application.company),
                  )
                }
                type="button"
              >
                <Download aria-hidden="true" size={16} />
                Download .ics
              </button>
            </>
          ) : null}
          {!application.archivedAt ? (
            <button
              className={actionClass}
              disabled={disabled}
              onClick={() => void onConvert()}
              type="button"
            >
              <ArrowRightLeft aria-hidden="true" size={16} />
              Convert to assessment
            </button>
          ) : null}
        </div>
      ) : null}
      {interview.notes ? (
        <p className="mt-3 whitespace-pre-wrap text-sm text-foreground">
          {interview.notes}
        </p>
      ) : null}
    </article>
  );
}

function InterviewDetail({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-muted">{label}</p>
      <p className="mt-1 text-foreground">{value || "—"}</p>
    </div>
  );
}

function InterviewForm({
  draft,
  error,
  isNew,
  isSaving,
  onCancel,
  onChange,
  onSave,
}: {
  draft: InterviewDraft;
  error: string;
  isNew: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onChange: Dispatch<SetStateAction<InterviewDraft | null>>;
  onSave: () => void;
}) {
  const fieldId = useId();
  function update<Key extends keyof InterviewDraft>(
    key: Key,
    value: InterviewDraft[Key],
  ) {
    onChange((current) => {
      if (!current) return current;
      const next = { ...current, [key]: value };
      if (key === "meetingUrl" && !current.platform.trim()) {
        next.platform = getMeetingPlatformName(next.meetingUrl) ?? current.platform;
      }
      return next;
    });
  }

  function updateStageType(value: InterviewType) {
    onChange({
      ...draft,
      proctored: isAssessmentStage(value) ? draft.proctored : false,
      type: value,
    });
  }

  function updateFormat(value: InterviewMode) {
    onChange({ ...draft, mode: value });
  }

  function updateDeadlineFields(value: {
    deadline: string;
    receivedAt: string;
  }) {
    onChange({
      ...draft,
      deadline: value.deadline,
      deadlineReceivedAt: value.receivedAt,
    });
  }

  return (
    <div className="mt-3 rounded-lg border border-border bg-surface-raised p-4" data-stage-editor>
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-foreground">
          {isNew ? "Add interview" : "Edit interview"}
        </h4>
        <button
          aria-label="Cancel stage editing"
          className="icon-button"
          disabled={isSaving}
          onClick={onCancel}
          type="button"
        >
          <X aria-hidden="true" size={16} />
        </button>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Round number">
          <input
            className="field-control"
            min="1"
            onChange={(event) => update("round", event.target.value)}
            step="1"
            type="number"
            value={draft.round}
          />
        </Field>
        <Field htmlFor={`${fieldId}-interview-type`} label="Interview type">
          <select
            id={`${fieldId}-interview-type`}
            className="field-control"
            onChange={(event) =>
              updateStageType(event.target.value as InterviewType)
            }
            value={draft.type}
          >
            {!INTERVIEW_TYPE_OPTIONS.some(
              (option) => option.value === draft.type,
            ) ? (
              <option value={draft.type}>
                {getInterviewTypeLabel(draft.type)}
              </option>
            ) : null}
            {INTERVIEW_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">What this step involves.</p>
        </Field>
        <Field htmlFor={`${fieldId}-format`} label="Format">
          <select
            id={`${fieldId}-format`}
            className="field-control"
            onChange={(event) =>
              updateFormat(event.target.value as InterviewMode)
            }
            value={draft.mode}
          >
            {INTERVIEW_MODE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">How this step takes place.</p>
        </Field>
        <Field label="Scheduled date/time">
          <DateTimeInput
            onChange={(value) => update("dateTime", value)}
            value={draft.dateTime}
          />
        </Field>
        <Field label="Location or address">
          <input
            className="field-control"
            onChange={(event) => update("location", event.target.value)}
            type="text"
            value={draft.location}
          />
        </Field>
        <Field label="Link">
          <input
            className="field-control"
            onChange={(event) => update("meetingUrl", event.target.value)}
            type="url"
            value={draft.meetingUrl}
          />
        </Field>
        <Field label="Platform or provider">
          <input
            className="field-control"
            onChange={(event) => update("platform", event.target.value)}
            placeholder="Teams, Zoom, HireVue…"
            type="text"
            value={draft.platform}
          />
        </Field>
        <InterviewDeadlineFields
          deadline={draft.deadline}
          onChange={updateDeadlineFields}
          receivedAt={draft.deadlineReceivedAt}
        />
        {shouldShowProctored(draft.type, draft.proctored) ? (
          <label className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-3 text-sm font-medium text-foreground sm:col-span-2">
            <input
              checked={draft.proctored}
              className="h-4 w-4 rounded border-border text-primary"
              onChange={(event) => update("proctored", event.target.checked)}
              type="checkbox"
            />
            <span>This assessment is proctored</span>
          </label>
        ) : null}
        <Field className="sm:col-span-2" label="Notes">
          <textarea
            className="field-control min-h-24 resize-y"
            onChange={(event) => update("notes", event.target.value)}
            value={draft.notes}
          />
        </Field>
      </div>
      {error ? (
        <p className="mt-3 text-sm font-medium text-destructive" role="alert">
          <LinkifiedText text={error} />
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:min-h-11"
          disabled={isSaving}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 max-md:min-h-11"
          disabled={isSaving}
          onClick={onSave}
          type="button"
        >
          {isSaving ? "Saving…" : isNew ? "Add interview" : "Save stage"}
        </button>
      </div>
    </div>
  );
}

function createDraft(interview?: Interview, suggestedRound?: number): InterviewDraft {
  return {
    dateTime: toDateTimeDraft(interview?.dateTime),
    deadline: toDateTimeDraft(
      interview ? calculateInterviewDeadline(interview) : undefined,
    ),
    deadlineReceivedAt: toDateTimeDraft(interview?.deadlineReceivedAt),
    location: interview?.location ?? "",
    meetingUrl: interview?.meetingUrl ?? "",
    mode: interview?.mode ?? "unknown",
    notes: interview?.notes ?? "",
    platform: interview?.platform ?? "",
    proctored: interview?.proctored ?? false,
    round: interview?.round ? String(interview.round) : String(suggestedRound ?? ""),
    type: interview?.type ?? "unknown",
  };
}

export function interviewDraftToUpdate(draft: InterviewDraft, original: Interview): InterviewUpdate {
  const initial = createDraft(original);
  const normalized = toInterviewUpdate(draft, draft.round ? Number(draft.round) : undefined);
  const changes: InterviewUpdate = changedDraftFields(draft, initial, normalized);
  if (draft.deadline === initial.deadline && draft.deadlineReceivedAt === initial.deadlineReceivedAt) {
    delete changes.deadlineEntryMode;
  }
  return changes;
}

function toInterviewUpdate(
  draft: InterviewDraft,
  round: number | undefined,
): InterviewDetailsInput {
  return {
    dateTime: trimOptional(draft.dateTime),
    deadline: trimOptional(draft.deadline),
    deadlineEntryMode: "exact",
    deadlineReceivedAt: trimOptional(draft.deadlineReceivedAt),
    location: trimOptional(draft.location),
    meetingUrl: trimOptional(draft.meetingUrl),
    mode: draft.mode,
    notes: trimOptional(draft.notes),
    platform: trimOptional(draft.platform),
    proctored: draft.proctored,
    round,
    type: draft.type,
  };
}

function sortInterviewHistory(interviews: Interview[]) {
  const now = Date.now();

  return [...interviews].sort((left, right) => {
    const leftTime = getSortTime(left, now);
    const rightTime = getSortTime(right, now);

    if (leftTime.group !== rightTime.group) return leftTime.group - rightTime.group;
    if (leftTime.time !== rightTime.time) {
      return leftTime.group === 2
        ? rightTime.time - leftTime.time
        : leftTime.time - rightTime.time;
    }

    return (
      (right.round ?? 0) - (left.round ?? 0) ||
      right.updatedAt.localeCompare(left.updatedAt)
    );
  });
}

function getSortTime(interview: Interview, now: number) {
  const times = [interview.dateTime, calculateInterviewDeadline(interview)]
    .map((value) => (value ? new Date(value).getTime() : Number.NaN))
    .filter((value) => !Number.isNaN(value));
  const upcoming = times.filter((value) => value >= now);

  if (upcoming.length > 0) return { group: 0, time: Math.min(...upcoming) };
  if (times.length === 0) return { group: 1, time: 0 };
  return { group: 2, time: Math.max(...times) };
}

function getOptionLabel<Value extends string>(
  options: ReadonlyArray<{ label: string; value: Value }>,
  value: Value,
) {
  return options.find((option) => option.value === value)?.label ?? value;
}

function formatOptionalDateTime(value?: string) {
  return value ? formatDateTime(value) : undefined;
}


