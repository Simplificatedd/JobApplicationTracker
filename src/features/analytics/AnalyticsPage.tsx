import {
  BarChart3,
  Hourglass,
  MessageCircleReply,
  Send,
  Settings2,
  Trophy,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useScrollStrip } from "../../hooks/useScrollStrip";
import { APPLICATION_STATUSES } from "../../lib/constants";
import { EARLIEST_YEAR } from "../../lib/dateTime";
import { createDateStamp } from "../../lib/domain";
import {
  calculateFollowUpDueDate,
  classifyReminderSeverity,
  severityLabel,
} from "../../lib/reminders";
import {
  APPLICATION_OUTCOME_PATH_LABELS,
  classifyApplicationOutcomePath,
  normalizeStatusActivities,
  type ApplicationOutcomePath,
} from "../../lib/statusHistory";
import type { AnalyticsSettings } from "../../types/analytics";
import type {
  Activity,
  Application,
  Assessment,
  Interview,
} from "../../types/application";
import type { UserSettings } from "../../types/settings";
import { ChartCard, StackedShareBar, StatTile } from "./charts";
import { fillPeriods } from "./TimeSeriesChart";
import {
  ActivityComparisonCard,
  bySourceName,
  CategoryChart,
  createCategoryColors,
  fromColorMap,
  getFollowUpColor,
  getOutcomeColor,
  getPathColor,
  getResponseTimeColor,
  getStatusColor,
  JOB_TYPE_COLORS,
  RESPONSE_TIME_SHORT_LABELS,
  StatusFlowCard,
  TimeChart,
  WORK_MODE_COLORS,
} from "./chartCards";
import {
  deriveApplicationsBySource,
  deriveAppliedByWeekday,
  deriveAssessmentTypes,
  deriveInterviewTypes,
  deriveJobTypeMix,
  deriveResponseRateBySource,
  deriveStatusTransitions,
  deriveTimeToFirstResponse,
  deriveTopCompanies,
  deriveWorkModeMix,
  toCumulative,
} from "./extraMetrics";
import { clearOnMouseLeave } from "./pointerDetails";

interface AnalyticsPageProps {
  activities: Activity[];
  analyticsSettings: AnalyticsSettings;
  assessments: Assessment[];
  applications: Application[];
  interviews: Interview[];
  onUpdateAnalyticsSettings: (settings: Partial<AnalyticsSettings>) => void;
  userSettings: UserSettings;
}

const CHART_GROUPS = ["Activity", "Pipeline and outcomes", "Breakdowns"] as const;

const chartOptions: Array<{
  group: (typeof CHART_GROUPS)[number];
  id: string;
  label: string;
}> = [
  { group: "Activity", id: "activityComparison", label: "Activity comparison" },
  { group: "Activity", id: "applicationsOverTime", label: "Applications over time" },
  { group: "Activity", id: "cumulativeApplications", label: "Cumulative applications" },
  { group: "Pipeline and outcomes", id: "statusPipeline", label: "Pipeline by status" },
  { group: "Pipeline and outcomes", id: "statusFlow", label: "Status flow" },
  { group: "Pipeline and outcomes", id: "followUpLoad", label: "Follow-up load" },
  { group: "Activity", id: "activityCalendar", label: "Activity calendar" },
  { group: "Activity", id: "statusChangesOverTime", label: "Status changes over time" },
  { group: "Activity", id: "interviewsOverTime", label: "Interviews over time" },
  { group: "Activity", id: "assessmentsOverTime", label: "Assessment invitations over time" },
  { group: "Pipeline and outcomes", id: "outcomes", label: "Offers and rejections" },
  { group: "Pipeline and outcomes", id: "applicationPaths", label: "Application paths" },
  { group: "Pipeline and outcomes", id: "responseRateBySource", label: "Response rate by source" },
  { group: "Pipeline and outcomes", id: "timeToFirstResponse", label: "Time to first response" },
  { group: "Breakdowns", id: "applicationsBySource", label: "Applications by source" },
  { group: "Breakdowns", id: "topCompanies", label: "Top companies" },
  { group: "Breakdowns", id: "workModeMix", label: "Work mode" },
  { group: "Breakdowns", id: "jobTypeMix", label: "Job type" },
  { group: "Breakdowns", id: "appliedByWeekday", label: "Applications by weekday" },
  { group: "Breakdowns", id: "interviewTypes", label: "Interview stage types" },
  { group: "Breakdowns", id: "assessmentTypes", label: "Assessment types" },
];

export function AnalyticsPage({
  activities,
  analyticsSettings,
  assessments,
  applications,
  interviews,
  onUpdateAnalyticsSettings,
  userSettings,
}: AnalyticsPageProps) {
  const scopedApplications = analyticsSettings.includeArchived
    ? applications
    : applications.filter((application) => !application.archivedAt);
  const scopedApplicationIds = new Set(
    scopedApplications.map((application) => application.id),
  );
  const scopedActivities = activities.filter((activity) =>
    scopedApplicationIds.has(activity.applicationId),
  );
  const scopedInterviews = interviews.filter((interview) =>
    scopedApplicationIds.has(interview.applicationId),
  );
  const scopedAssessments = assessments.filter((item) =>
    scopedApplicationIds.has(item.applicationId),
  );
  const [dateRange, setDateRange] = useState<DateRange>("all");
  // The date range is view-only state. Timeline charts filter each record by
  // its own date; outcome classification still sees the full record history.
  const rangeStart = getRangeStart(dateRange);
  const isInRange = (value?: string) => isInDateRange(value, rangeStart);
  const rangedApplications = scopedApplications.filter((application) =>
    isInRange(application.dateApplied || application.createdAt),
  );
  const rangedActivities = scopedActivities.filter((activity) =>
    isInRange(activity.createdAt),
  );
  const rangedInterviews = scopedInterviews.filter((interview) =>
    isInRange(interview.dateTime),
  );
  const rangedAssessments = scopedAssessments.filter((item) =>
    isInRange(item.receivedAt || item.createdAt),
  );
  const grouping = analyticsSettings.defaultTimeGrouping;
  // Shared so a source keeps the same colour across source charts.
  const sourceColorFor = createCategoryColors(
    deriveApplicationsBySource(rangedApplications),
  );
  const [isCustomizing, setIsCustomizing] = useState(false);
  const rangeStripRef = useRef<HTMLDivElement>(null);
  useScrollStrip(rangeStripRef, 2);
  const customizePanelId = useId();
  const visibleCharts = new Set(analyticsSettings.visibleCharts);
  const visibleChartCount = chartOptions.filter((chart) =>
    visibleCharts.has(chart.id),
  ).length;
  const hasData =
    scopedApplications.length > 0 ||
    scopedActivities.length > 0 ||
    scopedInterviews.length > 0;

  function toggleChart(chartId: string, checked: boolean) {
    onUpdateAnalyticsSettings({
      visibleCharts: checked
        ? [...analyticsSettings.visibleCharts, chartId]
        : analyticsSettings.visibleCharts.filter((id) => id !== chartId),
    });
  }

  return (
    <div className="space-y-5">
      <section className="surface-panel rounded-lg px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BarChart3 aria-hidden="true" className="text-muted" size={22} />
            <div className="min-w-0">
              {/* The page header already says "Analytics". */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold uppercase text-info">
                  Beta
                </span>
                <p className="text-sm text-muted">
                  Charts from your tracker data.
                </p>
              </div>
            </div>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {/* Below md the two range controls share one sideways-scrolling
                row; from md the wrapper drops out of the layout. */}
            <div
              className="scroll-strip flex min-w-0 gap-2 max-md:w-full md:contents"
              ref={rangeStripRef}
            >
              <SegmentedControl
                label="Analytics date range"
                onChange={setDateRange}
                options={DATE_RANGE_OPTIONS}
                value={dateRange}
              />
              <SegmentedControl
                label="Analytics time grouping"
                onChange={(value) =>
                  onUpdateAnalyticsSettings({ defaultTimeGrouping: value })
                }
                options={TIME_GROUPING_OPTIONS}
                value={analyticsSettings.defaultTimeGrouping}
              />
            </div>
            {/* On phones these two share the second row, and Customize wraps
                below rather than squeezing either label. */}
            <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-slate-50 touch:h-11 max-md:flex-1 max-md:gap-1.5 max-md:px-2">
              <input
                checked={analyticsSettings.includeArchived}
                className="h-4 w-4 rounded border-border text-primary"
                onChange={(event) =>
                  onUpdateAnalyticsSettings({
                    includeArchived: event.target.checked,
                  })
                }
                type="checkbox"
              />
              Include archived
            </label>
            <button
              aria-controls={customizePanelId}
              aria-expanded={isCustomizing}
              className={`touch-target inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3 text-sm font-medium transition touch:h-11 max-md:flex-1 max-md:gap-1.5 max-md:px-2 ${
                isCustomizing
                  ? "border-primary bg-blue-50 text-primary"
                  : "border-border text-foreground hover:bg-slate-50"
              }`}
              onClick={() => setIsCustomizing((current) => !current)}
              type="button"
            >
              {/* Decorative; hidden on phones so both second-row controls fit. */}
              <Settings2 aria-hidden="true" className="max-sm:hidden" size={16} />
              Customize
              <span className="rounded-full bg-slate-100 px-1.5 text-xs font-semibold text-muted">
                {visibleChartCount}/{chartOptions.length}
              </span>
            </button>
          </div>
        </div>
        {isCustomizing ? (
          <div
            className="mt-4 border-t border-border pt-4"
            id={customizePanelId}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">
              Analytics settings
            </p>
            <div className="mt-3 space-y-3">
              {CHART_GROUPS.map((group) => (
                <fieldset className="min-w-0" key={group}>
                  <legend className="mb-2 text-xs font-medium text-muted">
                    {group}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {chartOptions
                      .filter((chart) => chart.group === group)
                      .map((chart) => {
                        const isVisible = visibleCharts.has(chart.id);

                        return (
                          <label
                            className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition max-md:min-h-11 ${
                              isVisible
                                ? "border-primary/40 bg-blue-50 text-foreground"
                                : "border-border bg-surface text-muted hover:text-foreground"
                            }`}
                            key={chart.id}
                          >
                            <input
                              checked={isVisible}
                              className="h-4 w-4 shrink-0 rounded border-border text-primary"
                              onChange={(event) =>
                                toggleChart(chart.id, event.target.checked)
                              }
                              type="checkbox"
                            />
                            <span className="min-w-0 break-words">
                              {chart.label}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </fieldset>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {hasData ? (
        <KeyMetrics
          activities={scopedActivities}
          applications={rangedApplications}
          assessments={scopedAssessments}
          dateRange={dateRange}
          interviews={scopedInterviews}
        />
      ) : null}

      {!hasData ? (
        <section className="surface-panel rounded-lg px-6 py-12 text-center">
          <p className="text-base font-semibold text-foreground">
            No analytics data available
          </p>
          <p className="mt-2 text-sm text-muted">
            Add applications or activity to populate beta analytics.
          </p>
        </section>
      ) : (
        <section className="grid gap-4 xl:grid-cols-2">
          {visibleCharts.has("activityComparison") ? (
            <ActivityComparisonCard
              grouping={grouping}
              series={[
                {
                  color: "var(--chart-1)",
                  data: deriveApplicationsOverTime(rangedApplications, grouping),
                  id: "applications",
                  label: "Applications",
                },
                {
                  color: "var(--chart-2)",
                  data: deriveInterviewsOverTime(rangedInterviews, grouping),
                  id: "interviews",
                  label: "Interviews",
                },
                {
                  color: "var(--chart-3)",
                  data: deriveAssessmentsOverTime(rangedAssessments, grouping),
                  id: "assessments",
                  label: "Assessments",
                },
              ]}
            />
          ) : null}
          {visibleCharts.has("applicationsOverTime") ? (
            <TimeChart
              chartId="applicationsOverTime"
              color="var(--chart-1)"
              grouping={grouping}
              title="Applications over time"
              data={deriveApplicationsOverTime(rangedApplications, grouping)}
            />
          ) : null}
          {visibleCharts.has("cumulativeApplications") ? (
            <TimeChart
              chartId="cumulativeApplications"
              color="var(--chart-6)"
              description="Running total within the selected range"
              grouping={grouping}
              title="Cumulative applications"
              data={toCumulative(
                fillPeriods(
                  deriveApplicationsOverTime(rangedApplications, grouping),
                  grouping,
                ),
              )}
            />
          ) : null}
          {visibleCharts.has("statusPipeline") ? (
            <CategoryChart
              chartId="statusPipeline"
              colorFor={getStatusColor}
              summary={(data) => (
                <StackedShareBar colorFor={getStatusColor} data={data} />
              )}
              title="Pipeline by status"
              totalUnit="applications"
              views={["bars", "treemap", "waffle", "columns", "table"]}
              data={derivePipelineByStatus(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("statusFlow") ? (
            <StatusFlowCard links={deriveStatusTransitions(rangedActivities)} />
          ) : null}
          {visibleCharts.has("followUpLoad") ? (
            <CategoryChart
              chartId="followUpLoad"
              colorFor={getFollowUpColor}
              description="Current follow-ups; not limited by date range"
              title="Follow-up load"
              views={["bars", "donut", "columns", "table"]}
              data={deriveFollowUpLoad(scopedApplications, userSettings)}
            />
          ) : null}
          {visibleCharts.has("statusChangesOverTime") ? (
            <TimeChart
              chartId="statusChangesOverTime"
              color="var(--chart-7)"
              grouping={grouping}
              title="Status changes over time"
              data={deriveActivityOverTime(
                rangedActivities.filter(
                  (activity) => activity.type === "status_changed",
                ),
                grouping,
              )}
            />
          ) : null}
          {visibleCharts.has("interviewsOverTime") ? (
            <TimeChart
              chartId="interviewsOverTime"
              color="var(--chart-2)"
              grouping={grouping}
              title="Interviews over time"
              data={deriveInterviewsOverTime(rangedInterviews, grouping)}
            />
          ) : null}
          {visibleCharts.has("assessmentsOverTime") ? (
            <TimeChart
              chartId="assessmentsOverTime"
              color="var(--chart-3)"
              grouping={grouping}
              title="Assessment invitations over time"
              data={deriveAssessmentsOverTime(rangedAssessments, grouping)}
            />
          ) : null}
          {visibleCharts.has("outcomes") ? (
            <CategoryChart
              chartId="outcomes"
              colorFor={getOutcomeColor}
              title="Offers and rejections"
              views={["bars", "columns", "lollipop", "table"]}
              data={deriveOutcomes(
                rangedApplications,
                scopedActivities,
                scopedInterviews,
                scopedAssessments,
              )}
            />
          ) : null}
          {visibleCharts.has("applicationPaths") ? (
            <CategoryChart
              chartId="applicationPaths"
              colorFor={getPathColor}
              title="Application paths"
              totalUnit="applications"
              views={["bars", "treemap", "lollipop", "table"]}
              data={deriveApplicationPaths(
                rangedApplications,
                scopedActivities,
                scopedInterviews,
                scopedAssessments,
              )}
            />
          ) : null}
          {visibleCharts.has("responseRateBySource") ? (
            <CategoryChart
              chartId="responseRateBySource"
              colorFor={bySourceName(sourceColorFor)}
              description="Share past Awaiting Response (applications in brackets)"
              formatValue={(value) => `${value}%`}
              maxValue={100}
              notSetFilterId="responseRateBySource"
              showShare={false}
              title="Response rate by source"
              views={["bars", "radial", "lollipop", "table"]}
              data={deriveResponseRateBySource(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("timeToFirstResponse") ? (
            <CategoryChart
              chartId="timeToFirstResponse"
              colorFor={getResponseTimeColor}
              description="Days from applying to the first status change"
              shortLabel={(label) => RESPONSE_TIME_SHORT_LABELS[label] ?? label}
              title="Time to first response"
              views={["columns", "bars", "donut", "table"]}
              data={deriveTimeToFirstResponse(rangedApplications, scopedActivities)}
            />
          ) : null}
          {visibleCharts.has("applicationsBySource") ? (
            <CategoryChart
              chartId="applicationsBySource"
              colorFor={sourceColorFor}
              limit={8}
              notSetFilterId="applicationsBySource"
              overflowLabel="sources"
              title="Applications by source"
              totalUnit="applications"
              views={["bars", "treemap", "lollipop", "columns", "table"]}
              data={deriveApplicationsBySource(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("topCompanies") ? (
            <CategoryChart
              chartId="topCompanies"
              limit={8}
              notSetFilterId="topCompanies"
              overflowLabel="companies"
              title="Top companies"
              totalUnit="applications"
              views={["bars", "treemap", "lollipop", "table"]}
              data={deriveTopCompanies(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("workModeMix") ? (
            <CategoryChart
              chartId="workModeMix"
              colorFor={fromColorMap(WORK_MODE_COLORS)}
              notSetFilterId="workModeMix"
              title="Work mode"
              totalUnit="applications"
              views={["donut", "waffle", "bars", "treemap", "table"]}
              data={deriveWorkModeMix(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("jobTypeMix") ? (
            <CategoryChart
              chartId="jobTypeMix"
              colorFor={fromColorMap(JOB_TYPE_COLORS)}
              notSetFilterId="jobTypeMix"
              title="Job type"
              totalUnit="applications"
              views={["donut", "waffle", "bars", "treemap", "table"]}
              data={deriveJobTypeMix(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("appliedByWeekday") ? (
            <CategoryChart
              chartId="appliedByWeekday"
              colorFor={() => "var(--chart-1)"}
              description="Busiest day highlighted"
              emphasizeMax
              shortLabel={(label) => label.slice(0, 3)}
              title="Applications by weekday"
              totalUnit="applications"
              views={["columns", "radar", "bars", "table"]}
              data={deriveAppliedByWeekday(rangedApplications)}
            />
          ) : null}
          {visibleCharts.has("interviewTypes") ? (
            <CategoryChart
              chartId="interviewTypes"
              limit={8}
              notSetFilterId="interviewTypes"
              overflowLabel="types"
              title="Interview stage types"
              totalUnit="interviews"
              views={["bars", "donut", "treemap", "table"]}
              data={deriveInterviewTypes(rangedInterviews)}
            />
          ) : null}
          {visibleCharts.has("assessmentTypes") ? (
            <CategoryChart
              chartId="assessmentTypes"
              limit={8}
              notSetFilterId="assessmentTypes"
              overflowLabel="types"
              title="Assessment types"
              totalUnit="assessments"
              views={["bars", "donut", "treemap", "table"]}
              data={deriveAssessmentTypes(rangedAssessments)}
            />
          ) : null}
          {visibleCharts.has("activityCalendar") ? (
            <ActivityCalendar
              activities={rangedActivities}
              applications={rangedApplications}
              assessments={rangedAssessments}
              interviews={rangedInterviews}
            />
          ) : null}
        </section>
      )}
    </div>
  );
}

type DateRange = "all" | "30d" | "90d" | "12m";

const DATE_RANGE_OPTIONS: ReadonlyArray<{ label: string; value: DateRange }> = [
  { label: "All time", value: "all" },
  { label: "30 days", value: "30d" },
  { label: "90 days", value: "90d" },
  { label: "12 months", value: "12m" },
];

// Date-only values count from local midnight, the same as the range start.
export function isInDateRange(value: string | undefined, rangeStart: Date | null) {
  if (!rangeStart) return true;
  const date = value ? parseCalendarDate(value) : null;
  return Boolean(date && date >= rangeStart);
}

function getRangeStart(range: DateRange) {
  if (range === "all") {
    return null;
  }

  const start = new Date();
  start.setHours(0, 0, 0, 0);

  if (range === "12m") {
    start.setFullYear(start.getFullYear() - 1);
  } else {
    start.setDate(start.getDate() - (range === "30d" ? 30 : 90));
  }

  return start;
}

const TIME_GROUPING_OPTIONS: ReadonlyArray<{
  label: string;
  value: AnalyticsSettings["defaultTimeGrouping"];
}> = [
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
  { label: "Monthly", value: "monthly" },
];

function SegmentedControl<Value extends string>({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: Value) => void;
  options: ReadonlyArray<{ label: string; value: Value }>;
  value: Value;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  useScrollStrip(stripRef, options.length);

  return (
    <div
      aria-label={label}
      // Inside the phone row strip the row scrolls, so the control keeps its
      // full width there.
      className="scroll-strip inline-flex h-9 max-w-full shrink-0 items-center rounded-lg border border-border bg-background p-1 touch:h-11 max-md:max-w-none"
      ref={stripRef}
      role="radiogroup"
    >
      {options.map((option) => (
        <button
          aria-checked={option.value === value}
          className={`touch-target h-full shrink-0 whitespace-nowrap rounded-md px-2.5 text-sm font-medium transition sm:px-3 ${
            option.value === value
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
          key={option.value}
          onClick={() => onChange(option.value)}
          role="radio"
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function KeyMetrics({
  activities,
  applications,
  assessments,
  dateRange,
  interviews,
}: {
  activities: Activity[];
  applications: Application[];
  assessments: Assessment[];
  dateRange: DateRange;
  interviews: Interview[];
}) {
  const countWithStatus = (...statuses: Application["status"][]) =>
    applications.filter((application) => statuses.includes(application.status))
      .length;
  const withdrawn = countWithStatus("Withdrawn");
  const awaiting = countWithStatus("Awaiting Response");
  const responseBase = applications.length - withdrawn;
  const responded = responseBase - awaiting;
  const [offers, accepted] = deriveOutcomes(
    applications,
    activities,
    interviews,
    assessments,
  );
  const weeklyApplications = fillPeriods(
    deriveApplicationsOverTime(applications, "weekly"),
    "weekly",
  ).map((item) => item.value);
  const rangeLabel =
    DATE_RANGE_OPTIONS.find((option) => option.value === dateRange)?.label ??
    "All time";

  return (
    <section
      aria-label="Key metrics"
      className="grid grid-cols-2 gap-3 xl:grid-cols-4"
    >
      <StatTile
        detail={dateRange === "all" ? "All time" : `Applied in the last ${rangeLabel.toLowerCase()}`}
        accent="var(--chart-1)"
        icon={Send}
        label="Applications"
        sparkline={weeklyApplications}
        value={String(applications.length)}
      />
      <StatTile
        accent="var(--chart-2)"
        detail="Online assessments and interviews"
        icon={Hourglass}
        label="In progress"
        value={String(countWithStatus("Online Assessment", "Interviewing"))}
      />
      <StatTile
        accent="var(--chart-7)"
        detail={`${accepted.value} accepted`}
        icon={Trophy}
        label="Offers received"
        value={String(offers.value)}
      />
      <StatTile
        detail={
          responseBase > 0
            ? `${responded} of ${responseBase} heard back`
            : "No applications yet"
        }
        accent="var(--chart-3)"
        icon={MessageCircleReply}
        label="Response rate"
        progress={
          responseBase > 0 ? (responded / responseBase) * 100 : undefined
        }
        value={
          responseBase > 0
            ? `${Math.round((responded / responseBase) * 100)}%`
            : "–"
        }
      />
    </section>
  );
}

function ActivityCalendar({
  assessments,
  activities,
  applications,
  interviews,
}: {
  activities: Activity[];
  applications: Application[];
  interviews: Interview[];
  assessments: Assessment[];
}) {
  const days = deriveActivityCalendarDays(
    applications,
    activities,
    interviews,
    assessments,
  );
  const activeDays = days.filter((day) => day.tone !== "none").length;

  return (
    <ChartCard
      className="xl:col-span-2"
      description={`${activeDays} active ${activeDays === 1 ? "day" : "days"}`}
      title="Activity calendar"
    >
      <ActivityHeatmap days={days} />
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
        <LegendItem className={HEATMAP_TONE_CLASS.none} label="No activity" />
        <LegendItem className={HEATMAP_TONE_CLASS.activity} label="Any activity" />
        <LegendItem className={HEATMAP_TONE_CLASS.rejection} label="Rejection-only" />
      </div>
    </ChartCard>
  );
}

type CalendarDay = ReturnType<typeof deriveActivityCalendarDays>[number];

const HEATMAP_TONE_CLASS: Record<CalendarDay["tone"], string> = {
  none: "bg-slate-100",
  activity: "bg-emerald-500",
  rejection: "bg-red-400",
};

const WEEKDAY_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];

// A month label above seven days, which are 24px on touch screens so a finger can hit them.
const HEATMAP_ROWS_CLASS = "grid grid-rows-[14px_repeat(7,13px)] gap-[3px] touch:grid-rows-[14px_repeat(7,24px)]";

// Weeks are columns, so left and right move a whole week.
const DAY_STEPS: Record<string, number> = { ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1 };

function ActivityHeatmap({ days }: { days: CalendarDay[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeDay, setActiveDay] = useState<{
    day: CalendarDay;
    position: { left: number; top: number } | { right: number; top: number };
  } | null>(null);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  // Only one day is a Tab stop; the arrow keys reach the others.
  const tabStop = days.some((day) => day.date === focusedDate)
    ? focusedDate
    : createDateStamp(new Date());
  const weeks = groupDaysIntoWeeks(days);
  const monthLabels = getMonthLabels(weeks);

  useEffect(() => {
    const scroller = scrollRef.current;

    if (scroller) {
      scroller.scrollLeft = scroller.scrollWidth;
    }
  }, [weeks.length]);

  function showDay(day: CalendarDay, target: HTMLElement) {
    const scroller = scrollRef.current;

    if (!scroller) {
      return;
    }

    const cell = target.getBoundingClientRect();
    const container = scroller.getBoundingClientRect();
    const center = cell.left - container.left + cell.width / 2;
    const top = cell.top - container.top - 6;

    // A day scrolled out of view would show its summary outside the card.
    if (center < 0 || center > container.width) {
      setActiveDay(null);
      return;
    }

    // Line up with the day's own edge and open towards the middle, where there is room.
    setActiveDay({
      day,
      position: center > container.width / 2
        ? { right: Math.max(0, container.right - cell.right), top }
        : { left: Math.max(0, cell.left - container.left), top },
    });
  }

  function moveDayWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const step = DAY_STEPS[event.key];

    if (!step || event.target === event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    buttons[buttons.indexOf(event.target as HTMLButtonElement) + step]?.focus();
  }

  // Scrolling moves the days away from the summary, so close it, unless the
  // keyboard moved to a day that had to scroll into view.
  function handleScroll() {
    const focused = scrollRef.current?.querySelector<HTMLElement>("button:focus-visible");
    const day = focused && days.find((item) => item.date === focusedDate);

    if (day) {
      showDay(day, focused);
    } else {
      setActiveDay(null);
    }
  }

  return (
    <div className="relative">
      <div
        aria-label="Activity calendar. Use arrow keys to move between days."
        className="overflow-x-auto pb-1"
        onKeyDown={moveDayWithKeyboard}
        onScroll={handleScroll}
        ref={scrollRef}
        role="group"
        // Firefox makes scrollable areas Tab stops of their own.
        tabIndex={-1}
      >
        <div className="inline-flex gap-[3px]">
          <div className={`mr-1 ${HEATMAP_ROWS_CLASS} text-[10px] leading-[13px] text-muted touch:leading-[24px]`}>
            <span />
            {WEEKDAY_LABELS.map((label, index) => (
              <span key={index}>{label}</span>
            ))}
          </div>
          {weeks.map((week, weekIndex) => (
            <div className={HEATMAP_ROWS_CLASS} key={weekIndex}>
              <span className="whitespace-nowrap text-[10px] leading-[14px] text-muted">
                {monthLabels[weekIndex]}
              </span>
              {week.map((day, dayIndex) =>
                day ? (
                  <button
                    aria-label={`${formatCalendarDate(day.date)}. ${day.summary}`}
                    className={`h-[13px] w-[13px] rounded-[3px] transition touch:h-6 touch:w-6 hover:ring-2 hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-primary ${HEATMAP_TONE_CLASS[day.tone]}`}
                    key={day.date}
                    onBlur={() => setActiveDay(null)}
                    onFocus={(event) => {
                      setFocusedDate(day.date);
                      showDay(day, event.currentTarget);
                    }}
                    onPointerEnter={(event) => showDay(day, event.currentTarget)}
                    {...clearOnMouseLeave(() => setActiveDay(null))}
                    tabIndex={day.date === tabStop ? 0 : -1}
                    type="button"
                  />
                ) : (
                  <span key={`empty-${dayIndex}`} />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {activeDay ? (
        <div
          className="pointer-events-none absolute z-10 max-w-72 -translate-y-full rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-popover"
          style={activeDay.position}
        >
          <p className="font-semibold text-foreground">
            {formatCalendarDate(activeDay.day.date)}
          </p>
          <p className="mt-0.5 text-muted">
            {activeDay.day.summary.replace(/^On this date: /, "")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

// Columns are Sunday-first weeks; leading and trailing slots stay empty.
function groupDaysIntoWeeks(days: CalendarDay[]) {
  const weeks: Array<Array<CalendarDay | null>> = [];
  let currentWeek: Array<CalendarDay | null> = [];

  days.forEach((day, index) => {
    const weekday = new Date(`${day.date}T00:00:00.000Z`).getUTCDay();

    if (index === 0) {
      currentWeek = Array.from({ length: weekday }, () => null);
    } else if (weekday === 0) {
      weeks.push(currentWeek);
      currentWeek = [];
    }

    currentWeek.push(day);
  });

  if (currentWeek.length > 0) {
    weeks.push([
      ...currentWeek,
      ...Array.from({ length: 7 - currentWeek.length }, () => null),
    ]);
  }

  return weeks;
}

// Labels the first week of each month. When two labels would crowd each other
// (for example a partial first month), the later month keeps its label.
function getMonthLabels(weeks: Array<Array<CalendarDay | null>>) {
  const labels = weeks.map(() => "");
  let lastLabelIndex = -Infinity;

  weeks.forEach((week, weekIndex) => {
    const firstDay = week.find((day) => day !== null);
    const previousDay = weeks[weekIndex - 1]?.find((day) => day !== null);

    if (!firstDay || firstDay.date.slice(0, 7) === previousDay?.date.slice(0, 7)) {
      return;
    }

    if (weekIndex - lastLabelIndex < 3) {
      labels[lastLabelIndex] = "";
    }

    labels[weekIndex] = new Date(
      `${firstDay.date}T00:00:00.000Z`,
    ).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });
    lastLabelIndex = weekIndex;
  });

  return labels;
}

function formatCalendarDate(date: string) {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "short",
    year: "numeric",
  });
}

function LegendItem({
  className,
  label,
}: {
  className: string;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`h-3 w-3 rounded-[3px] ${className}`} />
      {label}
    </span>
  );
}

export function deriveApplicationsOverTime(
  applications: Application[],
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  return toChartData(
    groupDates(
      applications.map((application) => application.dateApplied || application.createdAt),
      grouping,
    ),
  );
}

export function derivePipelineByStatus(applications: Application[]) {
  return APPLICATION_STATUSES.map((status) => ({
    label: status,
    value: applications.filter((application) => application.status === status).length,
  }));
}

function deriveFollowUpLoad(
  applications: Application[],
  userSettings: UserSettings,
) {
  const counts = {
    overdue: 0,
    due_today: 0,
    due_soon: 0,
    upcoming: 0,
  };

  applications.forEach((application) => {
    const dueDate = calculateFollowUpDueDate(application);

    if (!dueDate) {
      return;
    }

    counts[classifyReminderSeverity(dueDate, userSettings.dueSoonDays)] += 1;
  });

  return Object.entries(counts).map(([severity, value]) => ({
    label: severityLabel(severity as keyof typeof counts),
    value,
  }));
}

function deriveActivityOverTime(
  activities: Activity[],
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  return toChartData(
    groupDates(
      activities.map((activity) => activity.createdAt),
      grouping,
    ),
  );
}

export function deriveInterviewsOverTime(
  interviews: Interview[],
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  return toChartData(
    groupDates(
      interviews
        .map((interview) => interview.dateTime)
        .filter((value): value is string => Boolean(value)),
      grouping,
    ),
  );
}

export function deriveAssessmentsOverTime(
  assessments: Assessment[],
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  return toChartData(
    groupDates(
      assessments.map((item) => item.receivedAt || item.createdAt),
      grouping,
    ),
  );
}

export function deriveOutcomes(
  applications: Application[],
  activities: Activity[],
  interviews: Interview[],
  assessments: Assessment[] = [],
) {
  const outcomePaths = applications.map((application) =>
    classifyApplicationOutcomePath(
      application,
      activities,
      interviews,
      assessments,
    ),
  );
  const offerPaths: ApplicationOutcomePath[] = [
    "accepted",
    "offer_pending",
    "offered_rejected",
  ];
  const rejectionPaths: ApplicationOutcomePath[] = [
    "offered_rejected",
    "assessment_rejected",
    "interviewed_rejected",
    "rejected_without_interview",
  ];

  return [
    {
      label: "Offers received",
      value: outcomePaths.filter((outcomePath) =>
        offerPaths.includes(outcomePath),
      ).length,
    },
    {
      label: "Accepted",
      value: outcomePaths.filter((outcomePath) => outcomePath === "accepted")
        .length,
    },
    {
      label: "Rejected",
      value: outcomePaths.filter((outcomePath) =>
        rejectionPaths.includes(outcomePath),
      ).length,
    },
  ];
}

const APPLICATION_OUTCOME_PATH_ORDER: ApplicationOutcomePath[] = [
  "accepted",
  "offer_pending",
  "offered_rejected",
  "online_assessment",
  "assessment_rejected",
  "interviewing",
  "interviewed_rejected",
  "rejected_without_interview",
  "awaiting_response",
  "withdrawn",
];

export function deriveApplicationPaths(
  applications: Application[],
  activities: Activity[],
  interviews: Interview[],
  assessments: Assessment[] = [],
) {
  const counts = new Map<ApplicationOutcomePath, number>();

  applications.forEach((application) => {
    const outcomePath = classifyApplicationOutcomePath(
      application,
      activities,
      interviews,
      assessments,
    );

    counts.set(outcomePath, (counts.get(outcomePath) ?? 0) + 1);
  });

  return APPLICATION_OUTCOME_PATH_ORDER.map((outcomePath) => ({
    label: APPLICATION_OUTCOME_PATH_LABELS[outcomePath],
    value: counts.get(outcomePath) ?? 0,
  })).filter((item) => item.value > 0);
}

export function deriveActivityCalendarDays(
  applications: Application[],
  activities: Activity[],
  interviews: Interview[],
  assessments: Assessment[] = [],
) {
  const assessmentEventDate = (item: Assessment) =>
    item.submittedAt ||
    item.scheduledStart ||
    item.receivedAt ||
    item.createdAt;
  const dateValues = [
    ...assessments.map(assessmentEventDate),
    ...applications.map(
      (application) => application.dateApplied || application.createdAt,
    ),
    ...activities.map((activity) => activity.createdAt),
    ...interviews
      .map((interview) => interview.dateTime)
      .filter((value): value is string => Boolean(value)),
  ];
  const earliest = dateValues
    .map(parseCalendarDate)
    // A mistyped year would draw a square for every day since then.
    .filter((date): date is Date => date !== null && date.getFullYear() >= EARLIEST_YEAR)
    .sort((left, right) => left.getTime() - right.getTime())[0];
  const start = startOfMonth(earliest ?? new Date());
  const end = endOfMonth(new Date());
  const activityByDate = new Map<string, Activity[]>();
  const applicationByDate = new Map<string, Application[]>();
  const interviewsByDate = new Map<string, Interview[]>();

  activities.forEach((activity) => {
    const key = toDateKey(activity.createdAt);
    if (!key) return;
    activityByDate.set(key, [...(activityByDate.get(key) ?? []), activity]);
  });
  applications.forEach((application) => {
    const key = toDateKey(application.dateApplied || application.createdAt);
    if (!key) return;
    applicationByDate.set(key, [...(applicationByDate.get(key) ?? []), application]);
  });
  interviews.forEach((interview) => {
    if (!interview.dateTime) return;
    const key = toDateKey(interview.dateTime);
    if (!key) return;
    interviewsByDate.set(key, [...(interviewsByDate.get(key) ?? []), interview]);
  });

  const days = [];

  for (
    let cursor = new Date(start);
    cursor <= end;
    cursor.setDate(cursor.getDate() + 1)
  ) {
    const key = createDateStamp(cursor);
    const dayActivities = activityByDate.get(key) ?? [];
    const dayApplications = applicationByDate.get(key) ?? [];
    const dayInterviews = interviewsByDate.get(key) ?? [];
    const eventCounts = getCalendarEventCounts(
      dayApplications,
      dayActivities,
      dayInterviews,
    );
    const assessmentEvents = assessments.filter(
      (item) => toDateKey(assessmentEventDate(item)) === key,
    ).length;
    const summaryParts = [
      countLabel(assessmentEvents, "assessment event", "assessment events"),
      countLabel(eventCounts.applications, "job applied", "jobs applied"),
      countLabel(
        eventCounts.interviews,
        "interview scheduled",
        "interviews scheduled",
      ),
      countLabel(eventCounts.offers, "offer"),
      countLabel(eventCounts.rejections, "rejection"),
      countLabel(eventCounts.statusChanges, "major status change"),
    ].filter(Boolean);
    const primaryActivityCount =
      assessmentEvents +
      eventCounts.applications +
      eventCounts.interviews +
      eventCounts.offers +
      eventCounts.rejections;
    const hasAnyActivity = primaryActivityCount > 0 || eventCounts.statusChanges > 0;
    const hasOnlyRejections =
      eventCounts.rejections > 0 &&
      primaryActivityCount === eventCounts.rejections;

    days.push({
      date: key,
      tone: !hasAnyActivity
        ? ("none" as const)
        : hasOnlyRejections
          ? ("rejection" as const)
          : ("activity" as const),
      summary: hasAnyActivity
        ? `On this date: ${summaryParts.join("; ")}.`
        : `On this date: no activity.`,
    });
  }

  return days;
}

function getCalendarEventCounts(
  applications: Application[],
  activities: Activity[],
  interviews: Interview[],
) {
  const statusEvents = normalizeStatusActivities(activities).filter(
    (activity) =>
      (activity.type === "created" || activity.type === "status_changed") &&
      activity.statusFrom !== activity.statusTo,
  );

  return {
    applications: applications.length,
    interviews: interviews.length,
    offers: statusEvents.filter((activity) => activity.statusTo === "Offered")
      .length,
    rejections: statusEvents.filter((activity) => activity.statusTo === "Rejected")
      .length,
    statusChanges: activities.filter(
      (activity) => activity.type === "status_changed",
    ).length,
  };
}

function groupDates(
  dates: string[],
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  return dates.reduce((counts, value) => {
    const date = parseCalendarDate(value);

    if (!date) {
      return counts;
    }

    const key = getGroupKey(date, grouping);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
  }, new Map<string, number>());
}

function toChartData(counts: Map<string, number>) {
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([label, value]) => ({ label, value }));
}

function getGroupKey(
  date: Date,
  grouping: AnalyticsSettings["defaultTimeGrouping"],
) {
  // Keys are the viewer's local calendar days, like the activity calendar.
  if (grouping === "daily") {
    return createDateStamp(date);
  }

  if (grouping === "monthly") {
    return createDateStamp(date).slice(0, 7);
  }

  const start = new Date(date);
  start.setDate(date.getDate() - date.getDay());
  return `${createDateStamp(start)} week`;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function toDateKey(value: string) {
  const date = parseCalendarDate(value);
  return date ? createDateStamp(date) : undefined;
}

function parseCalendarDate(value: string) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return null;
  // Literal application dates identify a calendar day, not a UTC instant.
  if (dateOnly && createDateStamp(date) !== value) return null;
  return date;
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  if (count === 0) {
    return null;
  }

  return `${count} ${count === 1 ? singular : plural}`;
}
