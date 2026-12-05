import { X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

// A short, non-blocking message after an action, such as "Archived “Data
// Intern”." with Undo (#318). One at a time; a new notice replaces the last.

interface Notice {
  action?: { label: string; onClick: () => void };
  id: number;
  message: string;
}

const NOTICE_MS = 8000;
let current: Notice | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function emit(notice: Notice | null) {
  current = notice;
  listeners.forEach((listener) => listener());
}

export function showNotice(message: string, action?: Notice["action"]) {
  emit({ action, id: nextId++, message });
}

export function getNotice() {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function AppNotice({ page }: { page: string }) {
  const notice = useSyncExternalStore(subscribe, getNotice, getNotice);

  // Leaving the page drops the notice; one that stays would cover the next
  // page's last row or button. The cleanup runs on page change, not on mount.
  useEffect(() => () => emit(null), [page]);

  // A notice with an action (Undo, View) stays until used, dismissed or
  // replaced, so keyboard users have time to reach it; others hide on their own.
  useEffect(() => {
    if (!notice || notice.action) return;
    const timer = setTimeout(() => emit(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // The live region is always in the page so screen readers announce new text.
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:bottom-6"
      role="status"
    >
      {notice ? (
        <div className="pointer-events-auto flex max-w-md items-center gap-3 rounded-lg bg-slate-900 py-2 pl-4 pr-2 text-sm text-white shadow-popover">
          <span className="min-w-0 break-words">{notice.message}</span>
          {notice.action ? (
            <button
              className="shrink-0 rounded-md px-2 py-1.5 font-semibold text-blue-200 hover:bg-white/10 max-md:min-h-11"
              onClick={() => {
                emit(null);
                notice.action?.onClick();
              }}
              type="button"
            >
              {notice.action.label}
            </button>
          ) : null}
          <button
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/10 max-md:h-11 max-md:w-11"
            onClick={() => emit(null)}
            type="button"
          >
            <X aria-hidden="true" size={16} />
            <span className="sr-only">Dismiss</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
