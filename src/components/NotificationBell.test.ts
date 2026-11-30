import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getOpenDialog } from "./AppDialogs";
import { changeAssessmentDate, changeDate, findVisibleNotificationsBell, NotificationBell, NotificationItem } from "./NotificationBell";
import { application } from "../test/assessmentFixtures";
import type { ReminderNotification } from "../lib/reminders";
const notice: ReminderNotification = {
  application, applicationId: application.id, interviewId: "interview", id: "notice",
  body: "", title: "Interview", group: "interviews", type: "interview", severity: "upcoming", sortAt: 0,
  dueAt: "2026-10-30T04:00:00Z",
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
// Answers the open date dialog the way a user would: validate, then save.
async function submitDate(value: string | ((current: string) => string)) {
  const request = getOpenDialog();
  if (request?.kind !== "date") throw new Error("No date dialog open");
  const entered = typeof value === "function" ? value(request.value) : value;
  const error = request.validate(entered);
  request.resolve(error ? null : entered);
  await Promise.resolve();
  return error;
}
it("rejects an impossible notification date without saving", async () => {
  const update = vi.fn();
  const done = changeDate(notice, update, update, "interview");
  expect(await submitDate("2026-99-99T99:99")).toBeTruthy();
  await done; expect(update).not.toHaveBeenCalled();
});
it("displays a local deadline and leaves a no-op edit unchanged", async () => {
  vi.stubEnv("TZ", "Asia/Singapore");
  const update = vi.fn();
  const done = changeDate(notice, update, update, "offer_deadline");
  expect(getOpenDialog()).toMatchObject({ type: "datetime-local", value: "2026-10-30T12:00" });
  await submitDate((current) => current);
  await done; expect(update).not.toHaveBeenCalled();
});
it("saves a valid edited instant to the intended interview", async () => {
  vi.stubEnv("TZ", "Asia/Singapore");
  const update = vi.fn();
  const done = changeDate(notice, vi.fn(), update, "interview");
  await submitDate("2026-10-30T13:00");
  await done; expect(update).toHaveBeenCalledWith("interview", { dateTime: "2026-10-30T05:00:00.000Z" });
});
it("asks for a follow-up date with a date picker and saves it", async () => {
  const update = vi.fn();
  const done = changeDate(notice, update, vi.fn(), "follow_up");
  expect(getOpenDialog()).toMatchObject({ type: "date" });
  await submitDate("2026-12-05");
  await done; expect(update).toHaveBeenCalledWith(application.id, { followUpDate: "2026-12-05", followUpNeeded: application.followUpNeeded });
});


it("rejects rolled-over assessment dates and preserves unchanged assessment instants", async () => {
  const update = vi.fn();
  const assessment = { ...notice, assessmentId: "assessment", type: "assessment_deadline" as const };
  let done = changeAssessmentDate(assessment, update);
  expect(await submitDate("2026-02-31T12:00")).toBeTruthy();
  await done; expect(update).not.toHaveBeenCalled();
  done = changeAssessmentDate(assessment, update);
  await submitDate((current) => current);
  await done; expect(update).not.toHaveBeenCalled();
});

it("marks the bell and finds the visible one after the phone panel closes at 768-1023px (#217)", () => {
  const html = renderToStaticMarkup(createElement(NotificationBell, {
    grouped: false, notifications: [], onDismiss: vi.fn(), onMarkOpened: vi.fn(), onOpenApplication: vi.fn(),
    onUpdateApplication: vi.fn(), onUpdateAssessment: vi.fn(), onUpdateInterview: vi.fn(),
  }));
  expect(html).toMatch(/<button[^>]*data-notifications-bell="true"[^>]*title="Notifications"/);
  const headerBell = { getClientRects: () => [] }, navigationBell = { getClientRects: () => [{}] };
  const querySelectorAll = vi.fn(() => [headerBell, navigationBell]);
  vi.stubGlobal("document", { querySelectorAll });
  expect(findVisibleNotificationsBell()).toBe(navigationBell);
  expect(querySelectorAll).toHaveBeenCalledWith("[data-notifications-bell]");
});

// #360: repeated card buttons say which reminder they act on; tooltips stay short.
it("adds the reminder title to each card action's screen-reader name (#360)", () => {
  const handlers = {
    onDismiss: vi.fn(), onOpenApplication: vi.fn(), onUpdateApplication: vi.fn(),
    onUpdateAssessment: vi.fn(), onUpdateInterview: vi.fn(),
  };
  const render = (notification: ReminderNotification) =>
    renderToStaticMarkup(createElement(NotificationItem, { notification, ...handlers }));
  const interview = render({ ...notice, title: "Scheduled stage 1 for ML Intern" });
  expect(interview).toContain('aria-label="Open application, Scheduled stage 1 for ML Intern"');
  expect(interview).toContain('aria-label="Change scheduled date and time, Scheduled stage 1 for ML Intern"');
  expect(interview).toContain('title="Open application"');
  // The spoken name keeps the visible word ("Time") so voice control can press it.
  const start = render({ ...notice, assessmentId: "assessment", title: "OA scheduled for ML Intern", type: "assessment_start" });
  expect(start).toMatch(/aria-label="Change assessment start time, OA scheduled for ML Intern"[^>]*>[\s\S]*?Time<\/button>/);
});
