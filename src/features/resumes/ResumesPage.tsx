import { LinkifiedText } from "../../components/LinkifiedText";
import { confirmAction } from "../../components/AppDialogs";
import {
  AlertTriangle,
  ChevronDown,
  CircleCheck,
  Download,
  Eye,
  FileText,
  Pencil,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { EmptyState } from "../../components/EmptyState";
import { firstVisible, NativeModal } from "../../components/NativeModal";
import { keepFocusAfterRemoval } from "../../lib/keepFocusAfterRemoval";
import { useResumeFileActions } from "../../hooks/useResumeFileActions";
import { changedDraftFields } from "../../lib/editIntent";
import { formatDate, formatUpdatedAt } from "../../lib/format";
import { formatFileSize } from "../../lib/resumeFiles";
import type {
  MutationResult,
  ResumeUploadAttempt,
  CoverLetterUploadAttempt,
  ResumeMetadataUpdate,
} from "../../store/useTrackerStore";
import type {
  Application,
  CoverLetterMetadata,
  ResumeMetadata,
} from "../../types/application";

interface ResumesPageProps {
  applications: Application[];
  getResumeFile: (id: string) => Promise<Blob>;
  onDeleteResume: (id: string) => Promise<MutationResult>;
  onUpdateResume: (
    id: string,
    input: ResumeMetadataUpdate,
    expectedDocument?: ResumeMetadata,
  ) => Promise<MutationResult>;
  onUploadResume: (
    file: File,
    options?: ResumeMetadataUpdate,
    allowDuplicate?: boolean,
  ) => Promise<ResumeUploadAttempt>;
  resumes: ResumeMetadata[];
  documentKind?: "cover letter" | "resume";
}

interface CoverLettersPageProps {
  applications: Application[];
  coverLetters: CoverLetterMetadata[];
  getCoverLetterFile: (id: string) => Promise<Blob>;
  onDeleteCoverLetter: (id: string) => Promise<MutationResult>;
  onUpdateCoverLetter: (
    id: string,
    input: ResumeMetadataUpdate,
    expectedDocument?: ResumeMetadata,
  ) => Promise<MutationResult>;
  onUploadCoverLetter: (
    file: File,
    options?: ResumeMetadataUpdate,
    allowDuplicate?: boolean,
  ) => Promise<CoverLetterUploadAttempt>;
}

export function CoverLettersPage({
  applications,
  coverLetters,
  getCoverLetterFile,
  onDeleteCoverLetter,
  onUpdateCoverLetter,
  onUploadCoverLetter,
}: CoverLettersPageProps) {
  return (
    <ResumesPage
      applications={applications}
      documentKind="cover letter"
      getResumeFile={getCoverLetterFile}
      onDeleteResume={onDeleteCoverLetter}
      onUpdateResume={onUpdateCoverLetter}
      onUploadResume={async (...args) => {
        const result = await onUploadCoverLetter(...args);
        return {
          duplicateOf: result.duplicateOf,
          resume: result.coverLetter,
          saved: result.saved,
        };
      }}
      resumes={coverLetters}
    />
  );
}

export function ResumesPage({
  applications,
  documentKind = "resume",
  getResumeFile,
  onDeleteResume,
  onUpdateResume,
  onUploadResume,
  resumes,
}: ResumesPageProps) {
  const isCoverLetter = documentKind === "cover letter";
  const documentLabel = isCoverLetter ? "Cover letter" : "Resume";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadMessage, setUploadMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [showUploadDetails, setShowUploadDetails] = useState(false);
  const uploadDetailsId = useId();
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    duplicateOf: ResumeMetadata;
    file: File;
  } | null>(null);
  const {
    actionError,
    clearActionError,
    downloadResume,
    previewResume,
    workingResumeId,
  } = useResumeFileActions(getResumeFile, documentLabel);
  const linkedCounts = getLinkedCounts(applications, isCoverLetter);

  async function handleUpload(file: File | undefined, allowDuplicate = false) {
    if (!file) {
      return;
    }

    setUploadError("");
    setUploadMessage("");
    clearActionError();
    setIsUploading(true);

    try {
      const options = {
        displayName,
        versionLabel,
      };
      const result = await onUploadResume(file, options, allowDuplicate);

      if (!result.saved && result.duplicateOf) {
        setPendingDuplicate({
          duplicateOf: result.duplicateOf,
          file,
        });
        return;
      }

      setPendingDuplicate(null);
      setDisplayName("");
      setVersionLabel("");

      setUploadMessage(`${documentLabel} uploaded.`);
    } catch (error) {
      setUploadError(getErrorMessage(error));
    } finally {
      setIsUploading(false);
    }
  }

  function cancelDuplicateUpload() {
    setPendingDuplicate(null);
  }

  async function confirmDelete(resume: ResumeMetadata) {
    const linkedCount = linkedCounts.get(resume.id) ?? 0;
    const message =
      linkedCount > 0
        ? `Delete "${resume.displayName}" and remove it from ${linkedCount} linked application${linkedCount === 1 ? "" : "s"}?`
        : `Delete "${resume.displayName}" permanently?`;

    // Read before confirm() so the item is known even if focus moves.
    const item = document.activeElement?.closest("[data-document-item]");
    if (await confirmAction({ body: message, confirmLabel: "Delete", title: "Delete document?" })) {
      clearUploadStatus();
      keepFocusAfterRemoval(item, "[data-document-item]", () => firstVisible("[data-document-upload]"), "button");
      onDeleteResume(resume.id);
    }
  }

  // The last upload's message no longer applies once another document action starts.
  function clearUploadStatus() {
    setUploadError("");
    setUploadMessage("");
  }

  function getDocumentItemProps(resume: ResumeMetadata): DocumentItemProps {
    return {
      documentLabel: documentKind,
      isWorking: workingResumeId === resume.id,
      linkedCount: linkedCounts.get(resume.id) ?? 0,
      onDelete: () => confirmDelete(resume),
      onDownload: () => {
        clearUploadStatus();
        void downloadResume(resume);
      },
      onPreview: () => {
        clearUploadStatus();
        void previewResume(resume);
      },
      onUpdate: (input, original) => {
        clearUploadStatus();
        return onUpdateResume(resume.id, input, original);
      },
      resume,
    };
  }

  return (
    <div className="space-y-5">
      <section className="surface-panel rounded-lg p-4 sm:p-5">
        {/* One Upload button opens the hidden file input. On phones the panel
            is just that button plus a toggle for the optional name and version. */}
        <input
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          onChange={(event) => {
            void handleUpload(event.target.files?.[0]);
            // Clear right away so picking the same file again (say, after a failed upload) fires change.
            event.currentTarget.value = "";
          }}
          ref={fileInputRef}
          type="file"
        />
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <Field
            className={showUploadDetails ? "" : "max-md:hidden"}
            id={`${uploadDetailsId}-name`}
            label="Display name"
          >
            <input
              className="field-control"
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Defaults to filename"
              type="text"
              value={displayName}
            />
          </Field>
          <Field
            className={showUploadDetails ? "" : "max-md:hidden"}
            id={`${uploadDetailsId}-version`}
            label="Version"
          >
            <input
              className="field-control"
              onChange={(event) => setVersionLabel(event.target.value)}
              placeholder="Frontend, data, product"
              type="text"
              value={versionLabel}
            />
          </Field>
          <button
            aria-describedby={`${uploadDetailsId}-hint`}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700 max-md:h-11 md:self-end"
            data-document-upload
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            <Upload aria-hidden="true" size={16} />
            {isUploading ? "Checking..." : `Upload ${documentKind}`}
          </button>
          <button
            aria-controls={`${uploadDetailsId}-name ${uploadDetailsId}-version`}
            aria-expanded={showUploadDetails}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11 md:hidden"
            onClick={() => setShowUploadDetails((current) => !current)}
            type="button"
          >
            <ChevronDown
              aria-hidden="true"
              className={`transition ${showUploadDetails ? "rotate-180" : ""}`}
              size={16}
            />
            {showUploadDetails ? "Hide name and version" : "Add name and version"}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted" id={`${uploadDetailsId}-hint`}>
          Optional: add a name and version, then choose a PDF or DOCX file.
          Uploading starts when you pick the file.
        </p>
        {/* Both regions stay in the page so screen readers announce new messages. */}
        <InlineAlert message={uploadError || actionError} tone="danger" />
        <InlineAlert message={uploadError || actionError ? "" : uploadMessage} tone="success" />
      </section>

      {resumes.length === 0 ? (
        <EmptyState
          action={
            <button
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700 max-md:h-11"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              type="button"
            >
              <Upload aria-hidden="true" size={16} />
              {`Upload ${documentKind}`}
            </button>
          }
          body="Upload PDF or DOCX versions to attach them to applications."
          icon={FileText}
          title={`${documentLabel} library`}
        />
      ) : (
        <section className="surface-panel overflow-hidden rounded-lg">
          {/* Cards below xl and the table from xl, as on the Applications page. */}
          <div className="grid gap-3 p-3 lg:grid-cols-2 xl:hidden">
            {resumes.map((resume) => (
              <ResumeCard
                {...getDocumentItemProps(resume)}
                key={resume.id}
              />
            ))}
          </div>
          {/* relative keeps absolutely positioned descendants, such as sr-only
              labels, inside the scroll box instead of widening the page. */}
          <div className="relative hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[1120px] table-fixed text-left">
              <thead className="border-b border-border bg-slate-50 text-xs font-semibold uppercase text-muted">
                <tr>
                  <Th width="18rem">Display name</Th>
                  <Th width="16rem">Original file</Th>
                  <Th width="12rem">Download name</Th>
                  <Th width="8rem">Type</Th>
                  <Th width="8rem">Size</Th>
                  <Th width="8rem">Storage</Th>
                  <Th width="9rem">Uploaded</Th>
                  <Th width="11rem">Updated</Th>
                  <Th width="11rem">Last used</Th>
                  <Th width="8rem">Linked</Th>
                  <Th pinned width="12rem">Actions</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {resumes.map((resume) => (
                  <ResumeRow
                    {...getDocumentItemProps(resume)}
                    key={resume.id}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {pendingDuplicate ? (
        <DuplicateResumeDialog
          documentLabel={documentKind}
          duplicateOf={pendingDuplicate.duplicateOf}
          error={uploadError}
          isUploading={isUploading}
          onCancel={cancelDuplicateUpload}
          onConfirm={() =>
            void handleUpload(pendingDuplicate.file, true)
          }
        />
      ) : null}
    </div>
  );
}

function DuplicateResumeDialog({
  documentLabel,
  duplicateOf,
  error,
  isUploading,
  onCancel,
  onConfirm,
}: {
  documentLabel: "cover letter" | "resume";
  duplicateOf: ResumeMetadata;
  error: string;
  isUploading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <NativeModal
      className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      describedBy="duplicate-resume-body"
      // The upload button is disabled, so may lose focus, while the file is checked.
      fallbackFocus={() => firstVisible("[data-document-upload]")}
      labelledBy="duplicate-resume-title"
      // Closing during the upload would hide it, not stop it.
      onRequestClose={() => { if (!isUploading) onCancel(); }}
      role="alertdialog"
    >
      <div className="w-full max-w-md rounded-lg bg-surface p-5 shadow-popover">
        <h2
          className="text-lg font-semibold text-foreground"
          id="duplicate-resume-title"
        >
          Exact duplicate {documentLabel}
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted" id="duplicate-resume-body">
          This file has the same contents as “{duplicateOf.displayName}”. No file
          has been saved yet.
        </p>
        <p className="mt-2 text-sm text-foreground">
          Upload it as a separate {documentLabel} anyway?
        </p>
        <SaveError message={error} />
        <div className="mt-5 flex justify-end gap-2">
          <button
            className="h-10 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-slate-50"
            data-initial-focus
            disabled={isUploading}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700"
            disabled={isUploading}
            onClick={onConfirm}
            type="button"
          >
            {isUploading ? "Uploading..." : "Upload anyway"}
          </button>
        </div>
      </div>
    </NativeModal>
  );
}

interface DocumentItemProps {
  documentLabel: "cover letter" | "resume";
  isWorking: boolean;
  linkedCount: number;
  onDelete: () => void;
  onDownload: () => void;
  onPreview: () => void;
  onUpdate: (input: ResumeMetadataUpdate, expectedDocument?: ResumeMetadata) => Promise<MutationResult>;
  resume: ResumeMetadata;
}

function getDocumentDraft(resume: ResumeMetadata) {
  return {
    displayName: resume.displayName,
    downloadFileName: resume.downloadFileName,
    notes: resume.notes ?? "",
    versionLabel: resume.versionLabel ?? "",
  };
}

type DocumentDraft = ReturnType<typeof getDocumentDraft>;

// Edit state shared by the table row and the card for one document.
function useDocumentMetadataEditor(
  resume: ResumeMetadata,
  onUpdate: DocumentItemProps["onUpdate"],
) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [nameError, setNameError] = useState("");
  const nameErrorId = useId();
  const [editBase, setEditBase] = useState(() => structuredClone(resume));
  const [draft, setDraft] = useState(() => getDocumentDraft(resume));

  function updateDraft(field: keyof DocumentDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function startEditing() {
    setEditBase(structuredClone(resume));
    setDraft(getDocumentDraft(resume));
    setNameError("");
    setIsEditing(true);
  }

  async function save() {
    const error = getDocumentDraftError(draft);
    setNameError(error);
    if (error) return;
    setIsSaving(true);
    setSaveError("");
    const result = await onUpdate(documentDraftToUpdate(draft, editBase), editBase);
    setIsSaving(false);

    if (!result.ok) {
      setSaveError(result.error);
      return;
    }

    setIsEditing(false);
  }

  function cancel() {
    setDraft(getDocumentDraft(resume));
    setNameError("");
    setIsEditing(false);
  }

  // Hide the error again once a name is typed, like the job title check.
  const showNameError = Boolean(nameError) && !draft.displayName.trim();

  return {
    cancel,
    draft,
    nameError: showNameError ? nameError : "",
    nameErrorId,
    isEditing,
    isSaving,
    save,
    saveError,
    startEditing,
    updateDraft,
  };
}

function ResumeRow({
  documentLabel,
  isWorking,
  linkedCount,
  onDelete,
  onDownload,
  onPreview,
  onUpdate,
  resume,
}: DocumentItemProps) {
  const editor = useDocumentMetadataEditor(resume, onUpdate);
  const { draft, isEditing } = editor;

  return (
    <tr className="text-sm text-foreground" data-document-item>
      <Td>
        {isEditing ? (
          <div className="space-y-2">
            <input
              aria-describedby={editor.nameError ? editor.nameErrorId : undefined}
              aria-invalid={editor.nameError ? "true" : "false"}
              aria-label="Display name"
              className="field-control"
              onChange={(event) =>
                editor.updateDraft("displayName", event.target.value)
              }
              value={draft.displayName}
            />
            <NameError editor={editor} />
            <input
              aria-label="Version label"
              className="field-control"
              onChange={(event) =>
                editor.updateDraft("versionLabel", event.target.value)
              }
              placeholder="Version label"
              value={draft.versionLabel}
            />
          </div>
        ) : (
          <div className="min-w-0">
            <p className="truncate font-semibold">{resume.displayName}</p>
            <p className="mt-1 truncate text-xs text-muted">
              {resume.versionLabel || "No version label"}
            </p>
          </div>
        )}
      </Td>
      <Td muted>
        {isEditing ? (
          <div className="space-y-2">
            <p className="truncate">{resume.originalFileName}</p>
            <textarea
              aria-label={`${documentLabel} notes`}
              className="field-control min-h-20 resize-y"
              onChange={(event) =>
                editor.updateDraft("notes", event.target.value)
              }
              placeholder="Notes"
              value={draft.notes}
            />
          </div>
        ) : (
          <div>
            <p className="truncate">{resume.originalFileName}</p>
            {resume.notes ? (
              <p className="mt-1 line-clamp-2 text-xs text-muted">{resume.notes}</p>
            ) : null}
          </div>
        )}
      </Td>
      <Td>
        {isEditing ? (
          <input
            className="field-control"
            onChange={(event) =>
              editor.updateDraft("downloadFileName", event.target.value)
            }
            value={draft.downloadFileName}
          />
        ) : (
          resume.downloadFileName
        )}
      </Td>
      <Td muted>{resume.fileExtension.toUpperCase()}</Td>
      <Td muted>{formatFileSize(resume.fileSize)}</Td>
      <Td>
        <StorageBadge resume={resume} />
      </Td>
      <Td muted>{formatDate(resume.uploadedAt)}</Td>
      <Td muted>{formatUpdatedAt(resume.updatedAt)}</Td>
      <Td muted>{resume.lastUsedAt ? formatUpdatedAt(resume.lastUsedAt) : "Unused"}</Td>
      <Td muted>{linkedCount}</Td>
      <Td pinned>
        <div className="flex items-center gap-1">
          <DocumentActions
            documentLabel={documentLabel}
            editor={editor}
            isWorking={isWorking}
            onDelete={onDelete}
            onDownload={onDownload}
            onPreview={onPreview}
            resume={resume}
          />
        </div>
        <SaveError message={editor.saveError} />
      </Td>
    </tr>
  );
}

function ResumeCard({
  documentLabel,
  isWorking,
  linkedCount,
  onDelete,
  onDownload,
  onPreview,
  onUpdate,
  resume,
}: DocumentItemProps) {
  const editor = useDocumentMetadataEditor(resume, onUpdate);
  const { draft, isEditing } = editor;

  return (
    <article className="min-w-0 rounded-lg border border-border bg-surface p-4 text-sm text-foreground" data-document-item>
      {isEditing ? (
        <div className="grid gap-3">
          {/* The error stays outside the label so it is not read as part of the field's name. */}
          <div>
            <Field label="Display name">
              <input
                aria-describedby={editor.nameError ? editor.nameErrorId : undefined}
                aria-invalid={editor.nameError ? "true" : "false"}
                className="field-control"
                onChange={(event) =>
                  editor.updateDraft("displayName", event.target.value)
                }
                value={draft.displayName}
              />
            </Field>
            <NameError editor={editor} />
          </div>
          <Field label="Version label">
            <input
              className="field-control"
              onChange={(event) =>
                editor.updateDraft("versionLabel", event.target.value)
              }
              value={draft.versionLabel}
            />
          </Field>
          <Field label="Download name">
            <input
              className="field-control"
              onChange={(event) =>
                editor.updateDraft("downloadFileName", event.target.value)
              }
              value={draft.downloadFileName}
            />
          </Field>
          <Field label="Notes">
            <textarea
              className="field-control min-h-20 resize-y"
              onChange={(event) =>
                editor.updateDraft("notes", event.target.value)
              }
              value={draft.notes}
            />
          </Field>
          <p className="break-words text-xs text-muted">
            Original file: {resume.originalFileName}
          </p>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="break-words font-semibold max-md:text-[15px]">{resume.displayName}</p>
              <p className="mt-1 truncate text-xs text-muted max-md:text-[13px]">
                {resume.versionLabel || "No version label"}
              </p>
            </div>
            <StorageBadge resume={resume} />
          </div>
          {resume.notes ? (
            <p className="mt-2 line-clamp-2 text-xs text-muted max-md:text-[13px]">{resume.notes}</p>
          ) : null}
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-3 text-xs">
            <DocumentMeta isWide label="Original file">
              {resume.originalFileName}
            </DocumentMeta>
            <DocumentMeta isWide label="Download name">
              {resume.downloadFileName}
            </DocumentMeta>
            <DocumentMeta label="Type">
              {resume.fileExtension.toUpperCase()} · {formatFileSize(resume.fileSize)}
            </DocumentMeta>
            <DocumentMeta label="Linked">{linkedCount}</DocumentMeta>
            <DocumentMeta label="Uploaded">{formatDate(resume.uploadedAt)}</DocumentMeta>
            <DocumentMeta label="Updated">{formatUpdatedAt(resume.updatedAt)}</DocumentMeta>
            <DocumentMeta isWide label="Last used">
              {resume.lastUsedAt ? formatUpdatedAt(resume.lastUsedAt) : "Unused"}
            </DocumentMeta>
          </dl>
        </>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
        <DocumentActions
          documentLabel={documentLabel}
          editor={editor}
          isWorking={isWorking}
          onDelete={onDelete}
          onDownload={onDownload}
          onPreview={onPreview}
          resume={resume}
          showLabels
        />
      </div>
      <SaveError message={editor.saveError} />
    </article>
  );
}

function DocumentMeta({
  children,
  isWide = false,
  label,
}: {
  children: React.ReactNode;
  isWide?: boolean;
  label: string;
}) {
  return (
    <div className={`min-w-0 ${isWide ? "col-span-2" : ""}`}>
      <dt className="font-semibold uppercase tracking-[0.08em] text-muted">
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm text-foreground max-md:text-[13px]">{children}</dd>
    </div>
  );
}

function DocumentActions({
  documentLabel,
  editor,
  isWorking,
  onDelete,
  onDownload,
  onPreview,
  resume,
  showLabels = false,
}: Pick<
  DocumentItemProps,
  "documentLabel" | "isWorking" | "onDelete" | "onDownload" | "onPreview" | "resume"
> & {
  editor: ReturnType<typeof useDocumentMetadataEditor>;
  showLabels?: boolean;
}) {
  if (editor.isEditing) {
    return (
      <>
        <IconAction
          disabled={editor.isSaving}
          itemName={resume.displayName}
          label="Save metadata"
          onClick={() => void editor.save()}
          shortLabel={editor.isSaving ? "Saving..." : "Save"}
          showLabel={showLabels}
        >
          <Save aria-hidden="true" size={16} />
        </IconAction>
        <IconAction
          disabled={editor.isSaving}
          itemName={resume.displayName}
          label="Cancel edit"
          onClick={editor.cancel}
          shortLabel="Cancel"
          showLabel={showLabels}
        >
          <X aria-hidden="true" size={16} />
        </IconAction>
      </>
    );
  }

  // Only PDFs open in a preview; for DOCX "preview" would be the same
  // download as the Download action, so it is not offered twice.
  const canPreview = resume.fileExtension === "pdf";

  return (
    <>
      {canPreview ? (
        <IconAction
          disabled={isWorking}
          itemName={resume.displayName}
          label={`Preview ${documentLabel}`}
          onClick={onPreview}
          shortLabel="Preview"
          showLabel={showLabels}
        >
          <Eye aria-hidden="true" size={16} />
        </IconAction>
      ) : null}
      <IconAction
        disabled={isWorking}
        itemName={resume.displayName}
        label={`Download ${documentLabel}`}
        onClick={onDownload}
        shortLabel="Download"
        showLabel={showLabels}
      >
        <Download aria-hidden="true" size={16} />
      </IconAction>
      <IconAction
        itemName={resume.displayName}
        label="Edit metadata"
        onClick={editor.startEditing}
        shortLabel="Edit"
        showLabel={showLabels}
      >
        <Pencil aria-hidden="true" size={16} />
      </IconAction>
      <IconAction
        itemName={resume.displayName}
        label={`Delete ${documentLabel}`}
        onClick={onDelete}
        shortLabel="Delete"
        showLabel={showLabels}
        tone="danger"
      >
        <Trash2 aria-hidden="true" size={16} />
      </IconAction>
    </>
  );
}

function StorageBadge({ resume }: { resume: ResumeMetadata }) {
  return (
    <span
      className={`rounded-md px-2 py-1 text-xs font-semibold ${
        resume.fileSize > 0
          ? "bg-green-50 text-success"
          : "bg-amber-50 text-warning"
      }`}
    >
      {resume.fileSize > 0 ? "Stored" : "Metadata"}
    </span>
  );
}

// role="alert" so screen readers speak the error when Save is pressed.
export function NameError({ editor }: { editor: Pick<ReturnType<typeof useDocumentMetadataEditor>, "nameError" | "nameErrorId"> }) {
  return editor.nameError ? (
    <p className="mt-1 text-xs font-medium text-destructive" id={editor.nameErrorId} role="alert">
      {editor.nameError}
    </p>
  ) : null;
}

function SaveError({ message }: { message: string }) {
  return message ? (
    <p className="mt-2 text-xs font-medium text-destructive" role="alert">
      <LinkifiedText text={message} />
    </p>
  ) : null;
}

function Field({
  children,
  className = "",
  id,
  label,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  label: string;
}) {
  return (
    <label className={`block ${className}`} id={id}>
      <span className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export function InlineAlert({
  message,
  tone,
}: {
  message: string;
  tone: "danger" | "success";
}) {
  const Icon = tone === "danger" ? AlertTriangle : CircleCheck;
  return (
    <div
      className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm empty:hidden ${
        tone === "danger"
          ? "border-red-200 bg-red-50 text-destructive"
          : "border-blue-200 bg-blue-50 text-info"
      }`}
      role={tone === "danger" ? "alert" : "status"}
    >
      {message ? (
        <>
          <Icon aria-hidden="true" className="mt-0.5 shrink-0" size={16} />
          <p><LinkifiedText text={message} /></p>
        </>
      ) : null}
    </div>
  );
}

function IconAction({
  children,
  disabled = false,
  itemName,
  label,
  onClick,
  shortLabel,
  showLabel = false,
  tone = "neutral",
}: {
  children: React.ReactNode;
  disabled?: boolean;
  /** Added to the screen-reader name so repeated buttons say which document they act on. */
  itemName: string;
  label: string;
  onClick: () => void;
  shortLabel: string;
  showLabel?: boolean;
  tone?: "danger" | "neutral";
}) {
  return (
    <button
      aria-label={`${label} ${itemName}`}
      className={`touch-target inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-border ${
        showLabel ? "px-3 text-sm font-semibold max-md:h-11" : "w-9"
      } ${
        tone === "danger"
          ? "text-destructive hover:bg-red-50"
          : showLabel
            ? "text-foreground hover:bg-slate-50"
            : "text-muted hover:bg-slate-50 hover:text-foreground"
      } disabled:cursor-not-allowed disabled:opacity-50`}
      disabled={disabled}
      onClick={onClick}
      title={showLabel ? undefined : label}
      type="button"
    >
      {children}
      {showLabel ? <span>{shortLabel}</span> : null}
    </button>
  );
}

// Keeps the Actions column on screen while the other columns scroll sideways.
const PINNED_CELL = "sticky right-0 shadow-[inset_1px_0_0_var(--color-border)]";

function Th({
  children,
  pinned = false,
  width,
}: {
  children: React.ReactNode;
  pinned?: boolean;
  width: string;
}) {
  return (
    <th className={`px-3 py-3 ${pinned ? `${PINNED_CELL} bg-slate-50` : ""}`} style={{ width }}>
      {children}
    </th>
  );
}

function Td({
  children,
  muted = false,
  pinned = false,
}: {
  children: React.ReactNode;
  muted?: boolean;
  pinned?: boolean;
}) {
  return (
    <td className={`px-3 py-3 align-top ${muted ? "text-muted" : ""} ${pinned ? `${PINNED_CELL} bg-surface` : ""}`}>
      <div className="min-w-0 truncate">{children}</div>
    </td>
  );
}

function getLinkedCounts(
  applications: Application[],
  useCoverLetterId = false,
) {
  const counts = new Map<string, number>();

  for (const application of applications) {
    const documentId = useCoverLetterId
      ? application.coverLetterId
      : application.resumeId;

    if (!documentId) {
      continue;
    }

    counts.set(documentId, (counts.get(documentId) ?? 0) + 1);
  }

  return counts;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Document action failed.";
}

export function getDocumentDraftError(draft: { displayName: string }) {
  return draft.displayName.trim() ? "" : "Display name is required.";
}

export function documentDraftToUpdate(
  draft: { displayName: string; downloadFileName: string; notes: string; versionLabel: string },
  original: ResumeMetadata,
): ResumeMetadataUpdate {
  return changedDraftFields(draft, {
    displayName: original.displayName, downloadFileName: original.downloadFileName,
    notes: original.notes ?? "", versionLabel: original.versionLabel ?? "",
  }, draft);
}
