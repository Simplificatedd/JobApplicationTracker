import { useId, useState, useSyncExternalStore } from "react";
import { normalizeFollowUpDateInput, validateFollowUpSchedule } from "../lib/followUps";
import type { Application } from "../types/application";
import { NativeModal } from "./NativeModal";
import { UnsavedChangesDialog } from "./UnsavedChangesDialog";

// In-app replacements for window.confirm and window.prompt. Callers await the
// answer; <AppDialogs /> renders whichever request is open.

interface ConfirmOptions {
  body: string;
  cancelLabel?: string;
  confirmLabel: string;
  confirmTone?: "danger" | "primary";
  title: string;
}

interface DateOptions {
  label: string;
  title: string;
  type: "date" | "datetime-local";
  // Returns an error message to keep the dialog open, or undefined to accept.
  validate: (value: string) => string | undefined;
  value: string;
}

type DialogRequest =
  | (ConfirmOptions & { kind: "confirm"; resolve: (confirmed: boolean) => void })
  | (DateOptions & { kind: "date"; resolve: (value: string | null) => void });

let current: DialogRequest | null = null;
const listeners = new Set<() => void>();

function open(request: DialogRequest) {
  // One dialog at a time: a new request cancels the previous one.
  if (current?.kind === "confirm") current.resolve(false);
  else current?.resolve(null);
  current = request;
  listeners.forEach((listener) => listener());
}

function close() {
  current = null;
  listeners.forEach((listener) => listener());
}

export function confirmAction(options: ConfirmOptions) {
  return new Promise<boolean>((resolve) => open({ ...options, kind: "confirm", resolve }));
}

// Resolves to the entered value, or null when cancelled.
export function askDate(options: DateOptions) {
  return new Promise<string | null>((resolve) => open({ ...options, kind: "date", resolve }));
}

// Resolves to the new follow-up date (undefined clears an optional one), or
// null when cancelled.
export async function askFollowUpDate(application: Pick<Application, "followUpDate" | "followUpNeeded">) {
  const value = await askDate({
    label: "Follow-up date",
    title: application.followUpNeeded ? "Set the follow-up date" : "Set the follow-up date (optional)",
    type: "date",
    validate: (input) => validateFollowUpSchedule(application.followUpNeeded ? "compulsory" : "optional", input),
    value: application.followUpDate ?? "",
  });
  return value === null ? null : normalizeFollowUpDateInput(value);
}

export function getOpenDialog() {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function AppDialogs() {
  const request = useSyncExternalStore(subscribe, getOpenDialog, getOpenDialog);
  if (!request) return null;
  if (request.kind === "confirm") {
    const answer = (confirmed: boolean) => { close(); request.resolve(confirmed); };
    return (
      <UnsavedChangesDialog
        body={request.body}
        cancelLabel={request.cancelLabel ?? "Cancel"}
        confirmLabel={request.confirmLabel}
        confirmTone={request.confirmTone}
        onCancel={() => answer(false)}
        onConfirm={() => answer(true)}
        title={request.title}
      />
    );
  }
  // Keyed so a new request starts with its own value and no stale error.
  return <DateDialog key={request.title + request.value} request={request} />;
}

function DateDialog({ request }: { request: Extract<DialogRequest, { kind: "date" }> }) {
  const id = useId();
  const [value, setValue] = useState(request.value);
  const [error, setError] = useState("");
  const cancel = () => { close(); request.resolve(null); };
  return (
    <NativeModal
      className="modal-overlay fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4"
      labelledBy={`${id}-title`}
      onRequestClose={cancel}
    >
      <form
        className="w-full max-w-md rounded-lg bg-surface shadow-popover"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const message = request.validate(value);
          if (message) { setError(message); return; }
          close(); request.resolve(value);
        }}
      >
        <header className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-base font-semibold text-foreground" id={`${id}-title`}>{request.title}</h2>
        </header>
        <div className="space-y-2 px-4 py-4 sm:px-5">
          <label className="block space-y-1" htmlFor={id}>
            <span className="text-xs font-semibold text-foreground">{request.label}</span>
            <input
              aria-describedby={error ? `${id}-error` : undefined}
              aria-invalid={Boolean(error)}
              className="field-control"
              data-initial-focus
              id={id}
              onChange={(event) => { setValue(event.target.value); setError(""); }}
              type={request.type}
              value={value}
            />
          </label>
          {error ? (
            <p className="text-sm font-medium text-destructive" id={`${id}-error`} role="alert">{error}</p>
          ) : null}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 px-4 pb-4 sm:px-5">
          <button
            className="h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11"
            onClick={cancel}
            type="button"
          >
            Cancel
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-blue-700 max-md:h-11"
            type="submit"
          >
            Save
          </button>
        </footer>
      </form>
    </NativeModal>
  );
}
