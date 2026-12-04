import {
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Columns3,
  FileText,
  Info,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  APPLICATION_STATUSES,
  getInterviewTypeLabel,
  INTERVIEW_TYPE_OPTIONS,
} from "../../lib/constants";
import { APPLICATION_SOURCES } from "../../lib/domain";
import { NativeModal } from "../../components/NativeModal";
import { getAnchoredMenuPosition, offsetForContainingBlock } from "../../lib/anchoredMenu";
import {
  APPLICATION_TABLE_COLUMNS,
  type ApplicationColumnId,
} from "./ApplicationsTable";
import {
  countActiveFilters,
  DEFAULT_APPLICATION_FILTERS,
  DEFAULT_SORT_STATE,
  FILTER_LABELS,
  FILTER_OPTIONS,
  PRESENCE_FILTER_OPTIONS,
  type ApplicationFilters,
  type SortState,
} from "./applicationFilters";
import type {
  ApplicationStatus,
  InterviewType,
  JobType,
  Priority,
  WorkMode,
} from "../../types/application";

interface ApplicationsToolbarProps {
  companyOptions?: string[];
  filters?: ApplicationFilters;
  locationOptions?: string[];
  needsAttentionOnly?: boolean;
  onColumnVisibilityChange?: (columns: string[]) => void;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
  onNeedsAttentionOnlyChange?: (value: boolean) => void;
  onResetFilters?: () => void;
  onResetColumnWidths?: () => void;
  onSearchQueryChange?: (value: string) => void;
  onSortChange?: (sort: SortState) => void;
  searchQuery?: string;
  sort?: SortState;
  visibleApplicationColumns?: string[];
}

export function ApplicationsToolbar({
  companyOptions = [],
  filters,
  locationOptions = [],
  needsAttentionOnly = false,
  onColumnVisibilityChange,
  onFilterChange,
  onNeedsAttentionOnlyChange,
  onResetFilters,
  onResetColumnWidths,
  onSearchQueryChange,
  onSortChange,
  searchQuery = "",
  sort = DEFAULT_SORT_STATE,
  visibleApplicationColumns = [],
}: ApplicationsToolbarProps) {
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false);
  const [isColumnsOpen, setIsColumnsOpen] = useState(false);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const currentFilters = filters ?? DEFAULT_APPLICATION_FILTERS;
  const activeFilterCount = countActiveFilters(
    currentFilters,
    needsAttentionOnly,
  );
  const hiddenColumnCount = APPLICATION_TABLE_COLUMNS.filter(
    (column) =>
      column.canHide && !visibleApplicationColumns.includes(column.id),
  ).length;

  return (
    <section className="surface-panel applications-toolbar rounded-lg p-4 xl:shrink-0 short:p-3">
      <div className="applications-toolbar-grid grid gap-3">
        <div className="grid min-w-0 gap-2">
          <label className="relative block min-w-0">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              size={18}
            />
            <span className="sr-only">Search applications</span>
            <input
              className="h-10 w-full rounded-lg border border-border bg-surface pl-10 pr-3 text-sm text-foreground placeholder:text-muted max-md:h-11"
              onChange={(event) => onSearchQueryChange?.(event.target.value)}
              placeholder="Search companies, jobs or descriptions"
              type="search"
              value={searchQuery}
            />
            {searchQuery ? (
              <button
                className="touch-target absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-slate-100 hover:text-foreground"
                onClick={() => onSearchQueryChange?.("")}
                type="button"
              >
                <X aria-hidden="true" size={15} />
                <span className="sr-only">Clear search</span>
              </button>
            ) : null}
          </label>
        </div>

        <div className="applications-toolbar-controls grid min-w-0 gap-2">
          <div className="applications-primary-filter min-w-0">
            <StatusFilter
              currentFilters={currentFilters}
              onFilterChange={onFilterChange}
            />
          </div>

          <div className="applications-primary-filter min-w-0">
            <FollowUpFilter
              currentFilters={currentFilters}
              onFilterChange={onFilterChange}
            />
          </div>

          <div className="applications-primary-filter min-w-0">
            <InterviewDateFilter
              currentFilters={currentFilters}
              onFilterChange={onFilterChange}
            />
          </div>

          <button
            aria-haspopup="dialog"
            className="inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11"
            onClick={() => setIsMoreFiltersOpen(true)}
            ref={filtersButtonRef}
            type="button"
          >
            <SlidersHorizontal aria-hidden="true" size={16} />
            <span className="truncate">Filters</span>
            {activeFilterCount > 0 ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                {activeFilterCount}
              </span>
            ) : null}
          </button>

          <button
            className="applications-toolbar-reset h-10 items-center max-md:hidden justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-slate-50"
            onClick={onResetFilters}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={16} />
            Reset
          </button>

          {/* Phones have no table headers, so sorting sits beside Filters. */}
          {onSortChange ? (
            <div className="min-w-0 md:hidden">
              <PhoneSortSelect onChange={onSortChange} sort={sort} />
            </div>
          ) : null}

          {/* Phone rows ignore columns entirely. */}
          <div className="applications-toolbar-columns-inline min-w-0 max-md:hidden">
            <ColumnsButton
              className="w-full"
              hiddenColumnCount={hiddenColumnCount}
              onClick={() => setIsColumnsOpen(true)}
            />
          </div>
        </div>
      </div>

      {isMoreFiltersOpen ? (
        <MoreFiltersModal
          companyOptions={companyOptions}
          currentFilters={currentFilters}
          locationOptions={locationOptions}
          needsAttentionOnly={needsAttentionOnly}
          onClose={() => setIsMoreFiltersOpen(false)}
          onFilterChange={onFilterChange}
          onNeedsAttentionOnlyChange={onNeedsAttentionOnlyChange}
          onResetFilters={onResetFilters}
        />
      ) : null}

      {isColumnsOpen ? (
        <ColumnsModal
          // The Columns buttons are desktop-only; if the window shrinks
          // below md while the dialog is open, return focus beside them.
          fallbackFocus={() => filtersButtonRef.current}
          onChange={onColumnVisibilityChange}
          onClose={() => setIsColumnsOpen(false)}
          onResetColumnWidths={onResetColumnWidths}
          visibleApplicationColumns={visibleApplicationColumns}
        />
      ) : null}
    </section>
  );
}

function ColumnsButton({
  className = "",
  hiddenColumnCount,
  onClick,
}: {
  className?: string;
  hiddenColumnCount: number;
  onClick: () => void;
}) {
  return (
    <button
      aria-haspopup="dialog"
      className={`inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-slate-50 ${className}`}
      onClick={onClick}
      type="button"
    >
      <Columns3 aria-hidden="true" size={16} />
      <span className="truncate">Columns</span>
      {hiddenColumnCount > 0 ? (
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
          {hiddenColumnCount}
        </span>
      ) : null}
    </button>
  );
}

export function ColumnsModal({
  fallbackFocus,
  onChange,
  onClose,
  onResetColumnWidths,
  visibleApplicationColumns,
}: {
  fallbackFocus?: () => HTMLElement | null | undefined;
  onChange?: (columns: string[]) => void;
  onClose: () => void;
  onResetColumnWidths?: () => void;
  visibleApplicationColumns: string[];
}) {
  const [draftColumns, setDraftColumns] = useState(visibleApplicationColumns);
  // The dialog covers the table, so confirm the reset in the button itself.
  const [hasResetColumnWidths, setHasResetColumnWidths] = useState(false);
  const idPrefix = useId();

  function updateColumn(columnId: ApplicationColumnId, checked: boolean) {
    if (checked) {
      setDraftColumns((current) => [...new Set([...current, columnId])]);
      return;
    }

    setDraftColumns((current) =>
      current.filter((currentColumn) => currentColumn !== columnId),
    );
  }

  function applyChanges() {
    onChange?.(draftColumns);
    onClose();
  }

  return (
    // NativeModal moves focus in, keeps it there, makes the page inert and
    // returns focus to the Columns button; Escape and backdrop clicks close.
    <NativeModal
      className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      fallbackFocus={fallbackFocus}
      labelledBy="columns-title"
      onRequestClose={onClose}
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-lg bg-surface shadow-popover">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <h2
            className="min-w-0 truncate text-lg font-semibold text-foreground"
            id="columns-title"
          >
            Columns
          </h2>
          <button className="icon-button" onClick={onClose} type="button">
            <X aria-hidden="true" size={18} />
            <span className="sr-only">Close columns</span>
          </button>
        </header>

        <div className="grid gap-2 overflow-y-auto px-4 py-5 sm:px-6">
          {APPLICATION_TABLE_COLUMNS.map((column) => {
            const checked =
              !column.canHide || draftColumns.includes(column.id);

            const checkboxId = `${idPrefix}-${column.id}`;

            // The label names only the checkbox and stretches its hit area
            // over the row; the info button sits outside it, painted above.
            return (
              <div
                className={`relative flex h-10 min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 text-sm font-medium text-foreground ${
                  column.canHide ? "" : "opacity-70"
                }`}
                key={column.id}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <label
                    className="truncate after:absolute after:inset-0 after:rounded-lg"
                    htmlFor={checkboxId}
                  >
                    {column.label}
                  </label>
                  <ColumnInfoTooltip columnId={column.id} />
                </span>
                <input
                  checked={checked}
                  className="h-4 w-4 shrink-0 rounded border-border text-primary"
                  disabled={!column.canHide}
                  id={checkboxId}
                  onChange={(event) =>
                    updateColumn(column.id, event.target.checked)
                  }
                  type="checkbox"
                />
              </div>
            );
          })}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          {onResetColumnWidths ? (
            <button
              className="mr-auto h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50"
              onClick={() => {
                onResetColumnWidths();
                setHasResetColumnWidths(true);
              }}
              type="button"
            >
              <span aria-live="polite">
                {hasResetColumnWidths ? "Column sizes reset" : "Reset column sizes"}
              </span>
            </button>
          ) : null}
          <button
            className="h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50"
            onClick={() =>
              setDraftColumns(
                APPLICATION_TABLE_COLUMNS.filter((column) => !column.canHide).map(
                  (column) => column.id,
                ),
              )
            }
            type="button"
          >
            Hide all
          </button>
          <button
            className="h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50"
            onClick={() =>
              setDraftColumns(
                APPLICATION_TABLE_COLUMNS.map((column) => column.id),
              )
            }
            type="button"
          >
            Show all
          </button>
          <button
            className="h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-slate-50"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700"
            onClick={applyChanges}
            type="button"
          >
            Apply
          </button>
        </footer>
      </div>
    </NativeModal>
  );
}

// Hover or keyboard focus shows the description on desktop; a tap toggles it
// on touch screens, where neither hover nor focus-visible applies. It is
// positioned against the viewport so the modal edge cannot clip it.
function ColumnInfoTooltip({ columnId }: { columnId: ApplicationColumnId }) {
  const description = COLUMN_DESCRIPTIONS[columnId];
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isToggled, setIsToggled] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(
    null,
  );
  const isOpen = isHovered || isFocused || isToggled;

  useLayoutEffect(() => {
    const anchor = buttonRef.current?.getBoundingClientRect();
    const tooltip = tooltipRef.current?.getBoundingClientRect();

    if (!isOpen || !anchor || !tooltip) {
      setPosition(null);
      return;
    }

    const position = getAnchoredMenuPosition({
      anchor,
      menuHeight: tooltip.height,
      menuWidth: tooltip.width,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    });
    // The filtered dialog's safe-area border shifts the fixed tooltip's origin.
    setPosition(offsetForContainingBlock(position, buttonRef.current?.closest("dialog")));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function close() {
      setIsHovered(false);
      setIsToggled(false);
    }

    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);

    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [isOpen]);

  return (
    <button
      aria-expanded={isToggled}
      aria-label={description}
      className="touch-target inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted hover:bg-slate-100 hover:text-foreground focus-visible:bg-slate-100 focus-visible:text-foreground"
      onBlur={() => {
        setIsFocused(false);
        setIsToggled(false);
      }}
      onClick={() => setIsToggled((current) => !current)}
      onFocus={(event) => setIsFocused(event.currentTarget.matches(":focus-visible"))}
      onPointerEnter={(event) => setIsHovered(event.pointerType === "mouse")}
      onPointerLeave={() => setIsHovered(false)}
      ref={buttonRef}
      type="button"
    >
      <Info aria-hidden="true" size={14} />
      {isOpen ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none fixed z-[60] w-56 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-surface px-3 py-2 text-left text-xs font-medium normal-case leading-5 text-foreground shadow-popover ${
            position ? "" : "invisible"
          }`}
          ref={tooltipRef}
          style={position ?? { left: 0, top: 0 }}
        >
          {description}
        </span>
      ) : null}
    </button>
  );
}

const COLUMN_DESCRIPTIONS: Record<ApplicationColumnId, string> = {
  actions: "Row menu for archive, restore, and delete actions.",
  applicationUrl: "Link to the job post or application portal.",
  company: "Employer, recruiter, or organization name.",
  contacts: "Number of people linked to this application.",
  coverLetterVersion: "Stored cover letter used for this application.",
  dateApplied: "Date you submitted the application.",
  offerDeadline: "Date and time by which the pending offer needs a response.",
  followUp: "Follow-up date and whether the follow-up is needed.",
  followUpPromptDays:
    "Whether handling a follow-up schedules another one, and after how many days.",
  interviewDateTime: "Scheduled date and time for the current stage.",
  interviewRound: "Current round number for this application.",
  interviewType: "Current stage type.",
  jobDescription: "Saved description or notes from the job posting.",
  jobTitle: "Role title; clicking it opens the application details.",
  jobType: "Role category such as internship, full-time, or contract.",
  location: "Job location or remote location label.",
  notes: "Private notes about the application.",
  priority: "Your priority level for this application.",
  resume: "Resume assigned to this application.",
  roleEndDate: "Expected end date for the role.",
  roleStartDate: "Expected start date for the role.",
  salary: "Salary, stipend, or pay range.",
  source: "Where you found the opportunity.",
  status: "Current stage in the application process.",
  updatedAt: "Most recent edit time for this application.",
  workMode: "Remote, hybrid, onsite, or unknown work arrangement.",
};

function StatusFilter({
  currentFilters,
  onFilterChange,
  showLabel,
}: {
  currentFilters: ApplicationFilters;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
  showLabel?: boolean;
}) {
  const picked = currentFilters.statuses;
  // The inline dropdown picks one status; several picked in the Filters dialog show as a count.
  return (
    <FilterSelect
      showLabel={showLabel}
      icon={SlidersHorizontal}
      label={FILTER_LABELS.statuses}
      onChange={(value) =>
        onFilterChange?.({
          statuses: value ? [value as ApplicationStatus] : [],
        })
      }
      value={picked.length > 1 ? "several" : picked[0] ?? ""}
    >
      <option value="">All statuses</option>
      {picked.length > 1 ? (
        <option disabled hidden value="several">{`${picked.length} statuses`}</option>
      ) : null}
      {APPLICATION_STATUSES.map((status) => (
        <option key={status} value={status}>
          {status}
        </option>
      ))}
    </FilterSelect>
  );
}

// Status is the most used filter, so the dialog shows it first and lets several be picked (#319).
function StatusChecklist({
  currentFilters,
  onFilterChange,
}: {
  currentFilters: ApplicationFilters;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
}) {
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="mb-1 block text-xs font-medium text-muted">{FILTER_LABELS.statuses}</legend>
      <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
        {APPLICATION_STATUSES.map((status) => (
          <label className="flex min-h-9 min-w-0 items-center gap-2 text-sm text-foreground max-md:min-h-11" key={status}>
            <input
              checked={currentFilters.statuses.includes(status)}
              className="h-4 w-4 shrink-0 rounded border-border text-primary"
              onChange={(event) =>
                onFilterChange?.({
                  // Keep the statuses in their usual order whatever order they're ticked in.
                  statuses: APPLICATION_STATUSES.filter((item) =>
                    item === status ? event.target.checked : currentFilters.statuses.includes(item),
                  ),
                })
              }
              type="checkbox"
            />
            <span className="truncate">{status}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function FollowUpFilter({
  currentFilters,
  onFilterChange,
  showLabel,
}: {
  currentFilters: ApplicationFilters;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
  showLabel?: boolean;
}) {
  return (
    <FilterSelect
      showLabel={showLabel}
      icon={ClipboardCheck}
      label={FILTER_LABELS.followUp}
      onChange={(value) =>
        onFilterChange?.({
          followUp: value as ApplicationFilters["followUp"],
        })
      }
      value={currentFilters.followUp}
    >
      <option value="">{FILTER_LABELS.followUp}</option>
      {FILTER_OPTIONS.followUp.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </FilterSelect>
  );
}

function InterviewDateFilter({
  currentFilters,
  onFilterChange,
  showLabel,
}: {
  currentFilters: ApplicationFilters;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
  showLabel?: boolean;
}) {
  return (
    <FilterSelect
      showLabel={showLabel}
      icon={CalendarDays}
      label={FILTER_LABELS.interview}
      onChange={(value) =>
        onFilterChange?.({
          interview: value as ApplicationFilters["interview"],
        })
      }
      value={currentFilters.interview}
    >
      <option value="">{FILTER_LABELS.interview}</option>
      {FILTER_OPTIONS.interview.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </FilterSelect>
  );
}

// The filters inside the More filters disclosure.
const MORE_FILTER_KEYS: (keyof ApplicationFilters)[] = [
  "followUp",
  "interview",
  "jobDescription",
  "applicationUrl",
  "offerDeadline",
  "roleStartDate",
  "roleEndDate",
  "followUpPromptDays",
  "interviewRound",
  "interviewType",
  "resume",
  "contacts",
  "coverLetterVersion",
  "salary",
  "notes",
  "source",
  "priority",
];

export function MoreFiltersModal({
  companyOptions,
  currentFilters,
  locationOptions,
  needsAttentionOnly,
  onClose,
  onFilterChange,
  onNeedsAttentionOnlyChange,
  onResetFilters,
}: {
  companyOptions: string[];
  currentFilters: ApplicationFilters;
  locationOptions: string[];
  needsAttentionOnly: boolean;
  onClose: () => void;
  onFilterChange?: (filters: Partial<ApplicationFilters>) => void;
  onNeedsAttentionOnlyChange?: (value: boolean) => void;
  onResetFilters?: () => void;
}) {
  const [hasActiveMoreFilter] = useState(() =>
    MORE_FILTER_KEYS.some(
      (key) => currentFilters[key] !== DEFAULT_APPLICATION_FILTERS[key],
    ),
  );

  return (
    // Same focus and dismissal handling as the Columns dialog; on phones the
    // page behind is also scroll-locked (see styles.css).
    <NativeModal
      className="applications-filter-dialog modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      labelledBy="more-filters-title"
      onRequestClose={onClose}
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-surface shadow-popover">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              className="truncate text-lg font-semibold text-foreground"
              id="more-filters-title"
            >
              Filters
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} type="button">
            <X aria-hidden="true" size={18} />
            <span className="sr-only">Close filters</span>
          </button>
        </header>

        <div className="grid gap-3 overflow-y-auto px-4 py-5 sm:grid-cols-2 sm:px-6">
          <label className="flex h-10 min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-medium text-foreground sm:col-span-2">
            <input
              checked={needsAttentionOnly}
              className="h-4 w-4 shrink-0 rounded border-border text-primary"
              onChange={(event) =>
                onNeedsAttentionOnlyChange?.(event.target.checked)
              }
              type="checkbox"
            />
            <span className="truncate">Needs attention</span>
          </label>

          <StatusChecklist
            currentFilters={currentFilters}
            onFilterChange={onFilterChange}
          />

          <FilterSelect
            showLabel
            icon={SlidersHorizontal}
            label={FILTER_LABELS.company}
            onChange={(value) => onFilterChange?.({ company: value })}
            value={currentFilters.company}
          >
            <option value="">{FILTER_LABELS.company}</option>
            {companyOptions.map((company) => (
              <option key={company} value={company}>
                {company}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            showLabel
            icon={MapPin}
            label={FILTER_LABELS.location}
            onChange={(value) => onFilterChange?.({ location: value })}
            value={currentFilters.location}
          >
            <option value="">{FILTER_LABELS.location}</option>
            {locationOptions.map((location) => (
              <option key={location} value={location}>
                {location}
              </option>
            ))}
          </FilterSelect>

          <PresenceFilterSelect
            showLabel
            label={FILTER_LABELS.dateApplied}
            onChange={(value) =>
              onFilterChange?.({
                dateApplied: value as ApplicationFilters["dateApplied"],
              })
            }
            value={currentFilters.dateApplied}
          />

          <FilterSelect
            showLabel
            icon={SlidersHorizontal}
            label={FILTER_LABELS.jobType}
            onChange={(value) =>
              onFilterChange?.({ jobType: value as JobType | "" })
            }
            value={currentFilters.jobType}
          >
            <option value="">{FILTER_LABELS.jobType}</option>
            {FILTER_OPTIONS.jobType.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            showLabel
            icon={SlidersHorizontal}
            label={FILTER_LABELS.workMode}
            onChange={(value) =>
              onFilterChange?.({ workMode: value as WorkMode | "" })
            }
            value={currentFilters.workMode}
          >
            <option value="">{FILTER_LABELS.workMode}</option>
            {FILTER_OPTIONS.workMode.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            showLabel
            icon={CalendarDays}
            label={FILTER_LABELS.updatedAt}
            onChange={(value) =>
              onFilterChange?.({
                updatedAt: value as ApplicationFilters["updatedAt"],
              })
            }
            value={currentFilters.updatedAt}
          >
            <option value="">{FILTER_LABELS.updatedAt}</option>
            {FILTER_OPTIONS.updatedAt.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FilterSelect>

          {/* Open on arrival when a filter inside is already active; the
              dialog mounts fresh each time, so this is worked out once. */}
          <details
            className="group sm:col-span-2"
            open={hasActiveMoreFilter}
          >
            <summary className="flex h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-sm font-semibold text-foreground max-md:h-11 [&::-webkit-details-marker]:hidden">
              More filters
              <ChevronDown
                aria-hidden="true"
                className="shrink-0 text-muted transition-transform group-open:rotate-180"
                size={16}
              />
            </summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <FollowUpFilter
                showLabel
                currentFilters={currentFilters}
                onFilterChange={onFilterChange}
              />

              <InterviewDateFilter
                showLabel
                currentFilters={currentFilters}
                onFilterChange={onFilterChange}
              />

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.jobDescription}
                onChange={(value) =>
                  onFilterChange?.({
                    jobDescription: value as ApplicationFilters["jobDescription"],
                  })
                }
                value={currentFilters.jobDescription}
              />

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.applicationUrl}
                onChange={(value) =>
                  onFilterChange?.({
                    applicationUrl: value as ApplicationFilters["applicationUrl"],
                  })
                }
                value={currentFilters.applicationUrl}
              />

              <FilterSelect
                showLabel
                icon={CalendarDays}
                label={FILTER_LABELS.offerDeadline}
                onChange={(value) =>
                  onFilterChange?.({
                    offerDeadline: value as ApplicationFilters["offerDeadline"],
                  })
                }
                value={currentFilters.offerDeadline}
              >
                <option value="">{FILTER_LABELS.offerDeadline}</option>
                {FILTER_OPTIONS.offerDeadline.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.roleStartDate}
                onChange={(value) =>
                  onFilterChange?.({
                    roleStartDate: value as ApplicationFilters["roleStartDate"],
                  })
                }
                value={currentFilters.roleStartDate}
              />

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.roleEndDate}
                onChange={(value) =>
                  onFilterChange?.({
                    roleEndDate: value as ApplicationFilters["roleEndDate"],
                  })
                }
                value={currentFilters.roleEndDate}
              />

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.followUpPromptDays}
                onChange={(value) =>
                  onFilterChange?.({
                    followUpPromptDays: value as ApplicationFilters["followUpPromptDays"],
                  })
                }
                value={currentFilters.followUpPromptDays}
              >
                <option value="">{FILTER_LABELS.followUpPromptDays}</option>
                {FILTER_OPTIONS.followUpPromptDays.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.interviewRound}
                onChange={(value) =>
                  onFilterChange?.({
                    interviewRound: value as ApplicationFilters["interviewRound"],
                  })
                }
                value={currentFilters.interviewRound}
              >
                <option value="">{FILTER_LABELS.interviewRound}</option>
                {FILTER_OPTIONS.interviewRound.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.interviewType}
                onChange={(value) =>
                  onFilterChange?.({
                    interviewType: value as InterviewType | "",
                  })
                }
                value={currentFilters.interviewType}
              >
                <option value="">{FILTER_LABELS.interviewType}</option>
                {currentFilters.interviewType &&
                !INTERVIEW_TYPE_OPTIONS.some(
                  (option) => option.value === currentFilters.interviewType,
                ) ? (
                  <option value={currentFilters.interviewType}>
                    {getInterviewTypeLabel(currentFilters.interviewType)}
                  </option>
                ) : null}
                {INTERVIEW_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <FilterSelect
                showLabel
                icon={FileText}
                label={FILTER_LABELS.resume}
                onChange={(value) =>
                  onFilterChange?.({
                    resume: value as ApplicationFilters["resume"],
                  })
                }
                value={currentFilters.resume}
              >
                <option value="">{FILTER_LABELS.resume}</option>
                {FILTER_OPTIONS.resume.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.contacts}
                onChange={(value) =>
                  onFilterChange?.({
                    contacts: value as ApplicationFilters["contacts"],
                  })
                }
                value={currentFilters.contacts}
              >
                <option value="">{FILTER_LABELS.contacts}</option>
                {FILTER_OPTIONS.contacts.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.coverLetterVersion}
                onChange={(value) =>
                  onFilterChange?.({
                    coverLetterVersion:
                      value as ApplicationFilters["coverLetterVersion"],
                  })
                }
                value={currentFilters.coverLetterVersion}
              />

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.salary}
                onChange={(value) =>
                  onFilterChange?.({
                    salary: value as ApplicationFilters["salary"],
                  })
                }
                value={currentFilters.salary}
              />

              <PresenceFilterSelect
                showLabel
                label={FILTER_LABELS.notes}
                onChange={(value) =>
                  onFilterChange?.({
                    notes: value as ApplicationFilters["notes"],
                  })
                }
                value={currentFilters.notes}
              />

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.source}
                onChange={(value) => onFilterChange?.({ source: value })}
                value={currentFilters.source}
              >
                <option value="">{FILTER_LABELS.source}</option>
                {APPLICATION_SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </FilterSelect>

              <FilterSelect
                showLabel
                icon={SlidersHorizontal}
                label={FILTER_LABELS.priority}
                onChange={(value) =>
                  onFilterChange?.({ priority: value as Priority | "" })
                }
                value={currentFilters.priority}
              >
                <option value="">{FILTER_LABELS.priority}</option>
                {FILTER_OPTIONS.priority.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FilterSelect>
            </div>
          </details>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          <button
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-slate-50 max-md:h-11"
            onClick={onResetFilters}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={16} />
            Reset
          </button>
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-blue-700 max-md:h-11"
            onClick={onClose}
            type="button"
          >
            Done
          </button>
        </footer>
      </div>
    </NativeModal>
  );
}


function PresenceFilterSelect({
  label,
  onChange,
  showLabel,
  value,
}: {
  label: string;
  onChange?: (value: string) => void;
  showLabel?: boolean;
  value?: string;
}) {
  return (
    <FilterSelect
      showLabel={showLabel}
      icon={FileText}
      label={label}
      onChange={onChange}
      value={value}
    >
      <option value="">{label}</option>
      {PRESENCE_FILTER_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </FilterSelect>
  );
}

const PHONE_SORT_OPTIONS: Array<{ label: string; sort: SortState }> = [
  { label: "Last updated", sort: DEFAULT_SORT_STATE },
  { label: "Newest applied", sort: { column: "dateApplied", direction: "descending" } },
  { label: "Oldest applied", sort: { column: "dateApplied", direction: "ascending" } },
  { label: "Company A–Z", sort: { column: "company", direction: "ascending" } },
  { label: "Job title A–Z", sort: { column: "jobTitle", direction: "ascending" } },
  { label: "Status", sort: { column: "status", direction: "ascending" } },
];

const sortKey = (sort: SortState) => `${sort.column}:${sort.direction}`;

export function PhoneSortSelect({
  onChange,
  sort,
}: {
  onChange: (sort: SortState) => void;
  sort: SortState;
}) {
  const value = sortKey(sort);
  const isTableSort = !PHONE_SORT_OPTIONS.some((option) => sortKey(option.sort) === value);

  return (
    <FilterSelect
      icon={ArrowUpDown}
      label="Sort applications"
      onChange={(next) => {
        const option = PHONE_SORT_OPTIONS.find((item) => sortKey(item.sort) === next);
        if (option) onChange(option.sort);
      }}
      value={value}
    >
      {/* A column sort chosen on a wider screen stays selected until changed. */}
      {isTableSort ? (
        <option disabled value={value}>
          Table sort
        </option>
      ) : null}
      {PHONE_SORT_OPTIONS.map((option) => (
        <option key={sortKey(option.sort)} value={sortKey(option.sort)}>
          {option.label}
        </option>
      ))}
    </FilterSelect>
  );
}

function FilterSelect({
  children,
  icon: Icon,
  label,
  onChange,
  showLabel = false,
  value,
}: {
  children: ReactNode;
  icon: typeof SlidersHorizontal;
  label: string;
  onChange?: (value: string) => void;
  // Shows the label above the select, so the field name stays visible once
  // a value is picked. The compact inline toolbar filters leave it off.
  showLabel?: boolean;
  value?: string;
}) {
  const id = useId();
  return (
    <div className="relative block min-w-0">
      <label
        className={
          showLabel ? "mb-1 block text-xs font-medium text-muted" : "sr-only"
        }
        htmlFor={id}
      >
        {label}
      </label>
      <span className="relative block">
        <Icon
          aria-hidden="true"
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          size={16}
        />
        <select
          className="h-10 w-full appearance-none rounded-lg border border-border bg-surface pl-9 pr-8 text-sm font-medium text-foreground max-md:h-11"
          id={id}
          onChange={(event) => onChange?.(event.target.value)}
          value={value}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
          size={16}
        />
      </span>
    </div>
  );
}
