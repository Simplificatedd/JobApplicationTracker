import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import { AppDialogs, askFollowUpDate, getOpenDialog } from "../../components/AppDialogs";
import { AppNotice, getNotice, showNotice } from "../../components/AppNotice";
import type { ComponentProps } from "react";
import { application, interview } from "../../test/assessmentFixtures";

// The same small hook-host approach used by the existing store tests. Exercise
// real editor handlers without adding a browser/DOM dependency to the project.
const host = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], cleanups: [] as (() => void)[] }));
vi.mock("react", () => ({
  useState(initial: unknown) {
    const i = host.cursor++;
    if (!(i in host.slots)) host.slots[i] = typeof initial === "function" ? initial() : initial;
    return [host.slots[i], (value: unknown) => { host.slots[i] = typeof value === "function" ? value(host.slots[i]) : value; }];
  },
  useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
    const i = host.cursor++; const previous = host.slots[i] as unknown[] | undefined;
    if (previous && deps.every((d, n) => Object.is(d, previous[n]))) return;
    host.slots[i] = deps;
    host.effects.push(() => { host.cleanups[i]?.(); host.cleanups[i] = effect() ?? (() => {}); });
  },
  useId() { return "test-id"; },
  useSyncExternalStore(_subscribe: unknown, getSnapshot: () => unknown) { return getSnapshot(); },
  createContext(value: unknown) { return { Provider: "context-provider", value }; },
  Fragment: "react-fragment",
  useRef(initial: unknown) {
    const i = host.cursor++;
    if (!(i in host.slots)) host.slots[i] = { current: initial };
    return host.slots[i];
  },
}));
import { ApplicationDetailPanel } from "./ApplicationDetailPanel";
import { InterviewsSection } from "./InterviewsSection";
import { AddApplicationModal } from "./AddApplicationModal";
import { AssessmentsSection } from "./AssessmentsSection";
import { ContactsPanel } from "./ContactsPanel";
import { findVisibleNotificationsBell, NotificationBell } from "../../components/NotificationBell";
import { AppShell } from "../../components/AppShell";
import { ApplicationsToolbar } from "./ApplicationsToolbar";
import { useVisibleViewportStyle } from "../../hooks/useVisibleViewport";
import { SettingsPage } from "../settings/SettingsPage";
import { ResumesPage } from "../resumes/ResumesPage";
import { DEFAULT_USER_SETTINGS } from "../../lib/domain";
import type { ReminderNotification } from "../../lib/reminders";
import type { Assessment } from "../../types/application";
import type { AssessmentActions } from "../../lib/assessments";

type Element = { type: unknown; props: Record<string, unknown> };
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node) || !("type" in node)) return [];
  const e = node as Element; return [e, ...elements(e.props.children)];
}
function text(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(text).join("");
  if (node && typeof node === "object" && "props" in node) return text((node as Element).props.text ?? (node as Element).props.children);
  return "";
}
const alertText = (node: unknown) => { const alert = elements(node).find(e => e.props.role === "alert"); return alert && text(alert); };
const named = (node: unknown, name: string) => elements(node).find(e => typeof e.type === "function" && e.type.name === name)!;
const button = (node: unknown, label: string) => elements(node).find(e => e.type === "button" && text(e.props.children).trim() === label)!;
function render<T>(component: () => T): T { host.cursor = 0; const tree = component(); host.effects.splice(0).forEach(effect => effect()); return tree; }
const call = (fn: unknown, ...args: unknown[]) => (fn as (...args: unknown[]) => unknown)(...args);

function fieldInput(tree: unknown, label: string) {
  const field = elements(tree).find(element => element.props.label === label)!;
  return elements(field.props.children).find(element => element.type === "input")!;
}

describe.each(["Add", "Edit"])("%s interview platform from link", (mode) => {
  function setup() {
    const props: ComponentProps<typeof InterviewsSection> = {
      application, interviews: mode === "Edit" ? [interview(1)] : [],
      onAdd: vi.fn().mockResolvedValue({ ok: true }), onUpdate: vi.fn().mockResolvedValue({ ok: true }),
      onDelete: vi.fn(), onConvert: vi.fn(),
    };
    const view = () => render(() => InterviewsSection(props));
    const tree = view();
    if (mode === "Add") call(button(tree, "Add interview").props.onClick);
    else call(named(tree, "InterviewCard").props.onEdit);
    const form = () => {
      const element = named(view(), "InterviewForm");
      return call(element.type, element.props);
    };
    const input = (label: string) => fieldInput(form(), label);
    const change = (label: string, value: string) => call(input(label).props.onChange, { target: { value } });
    return { props, view, input, change };
  }

  it.each(["", " \t "])("fills a blank platform (%j) and keeps it when the link changes", (blank) => {
    const { input, change } = setup();
    change("Platform or provider", blank);
    change("Link", "https://us02web.zoom.us/123");
    expect(input("Platform or provider").props.value).toBe("Zoom");
    change("Link", "https://teams.microsoft.com/meeting");
    expect(input("Platform or provider").props.value).toBe("Zoom");
    expect(input("Link").props.value).toBe("https://teams.microsoft.com/meeting");
  });

  it("keeps a typed value even when both handlers run before a render", () => {
    const { input } = setup();
    const platform = input("Platform or provider"), link = input("Link");
    call(platform.props.onChange, { target: { value: " Recruiter portal " } });
    call(link.props.onChange, { target: { value: "https://zoom.us/123" } });
    expect(input("Platform or provider").props.value).toBe(" Recruiter portal ");
  });

  it("lets the user edit or clear the filled value and fills again on a link edit", () => {
    const { input, change } = setup();
    change("Link", "https://zoom.us/123");
    const platform = input("Platform or provider");
    expect(platform.props.disabled).toBeUndefined();
    expect(platform.props.readOnly).toBeUndefined();
    change("Platform or provider", "My provider");
    expect(input("Platform or provider").props.value).toBe("My provider");
    const link = input("Link");
    change("Platform or provider", "");
    expect(input("Platform or provider").props.value).toBe("");
    call(link.props.onChange, { target: { value: "https://meet.google.com/abc" } });
    expect(input("Platform or provider").props.value).toBe("Google Meet");
  });

  it.each(["https://example.com", "not a url"])("leaves the platform blank for %s", (url) => {
    const { input, change } = setup();
    change("Link", url);
    expect(input("Platform or provider").props.value).toBe("");
  });

  it("submits the autofilled platform as a field change", () => {
    const { props, view, change } = setup();
    change("Link", "https://app.hirevue.com/123");
    call(named(view(), "InterviewForm").props.onSave);
    const save = mode === "Add" ? props.onAdd : props.onUpdate;
    const input = (save as Mock).mock.calls[0][mode === "Add" ? 0 : 1];
    expect(input).toMatchObject({ platform: "HireVue", meetingUrl: "https://app.hirevue.com/123" });
  });
});
describe("Add job interview platform from link", () => {
  function setup() {
    const props: ComponentProps<typeof AddApplicationModal> = {
      applications: [], coverLetters: [], resumes: [], defaultFollowUpPromptDays: 7,
      isOpen: true, onClose: vi.fn(), onCreate: vi.fn().mockResolvedValue({ ok: true }),
    };
    const view = () => render(() => AddApplicationModal(props));
    const status = elements(view()).find(element => element.props.label === "Status")!;
    call(elements(status.props.children).find(element => element.type === "select")!.props.onChange,
      { target: { value: "Interviewing" } });
    const input = (label: string) => fieldInput(view(), label);
    const change = (label: string, value: string) => call(input(label).props.onChange, { target: { value } });
    return { props, view, input, change };
  }

  it.each(["", " \t "])("fills a blank platform (%j) and keeps it when the link changes", (blank) => {
    const { input, change } = setup();
    change("Platform or provider", blank);
    change("Link", "https://us02web.zoom.us/123");
    expect(input("Platform or provider").props.value).toBe("Zoom");
    change("Link", "https://teams.live.com/meeting");
    expect(input("Platform or provider").props.value).toBe("Zoom");
    expect(input("Link").props.value).toBe("https://teams.live.com/meeting");
  });

  it("keeps a typed value even when both handlers run before a render", () => {
    const { input } = setup();
    const platform = input("Platform or provider"), link = input("Link");
    call(platform.props.onChange, { target: { value: " Recruiter portal " } });
    call(link.props.onChange, { target: { value: "https://zoom.us/123" } });
    expect(input("Platform or provider").props.value).toBe(" Recruiter portal ");
  });

  it("lets the user edit or clear the filled value and fills again on a link edit", () => {
    const { input, change } = setup();
    change("Link", "https://zoom.us/123");
    const platform = input("Platform or provider");
    expect(platform.props.disabled).toBeUndefined();
    expect(platform.props.readOnly).toBeUndefined();
    change("Platform or provider", "My provider");
    expect(input("Platform or provider").props.value).toBe("My provider");
    const link = input("Link");
    change("Platform or provider", "");
    expect(input("Platform or provider").props.value).toBe("");
    call(link.props.onChange, { target: { value: "https://acme.webex.com/abc" } });
    expect(input("Platform or provider").props.value).toBe("Webex");
  });

  it.each(["https://example.com", "not a url"])("leaves the platform blank for %s", (url) => {
    const { input, change } = setup();
    change("Link", url);
    expect(input("Platform or provider").props.value).toBe("");
  });

  it("submits the autofilled platform as a field change", () => {
    const { props, view, change } = setup();
    change("Job title", "Engineer");
    change("Link", "https://app.hirevue.com/123");
    const form = elements(view()).find(element => element.type === "form")!;
    call(form.props.onSubmit, { preventDefault: vi.fn() });
    expect((props.onCreate as Mock).mock.calls[0][0]).toMatchObject({
      interviewPlatform: "HireVue", interviewMeetingUrl: "https://app.hirevue.com/123",
    });
  });
});

const listeners = vi.hoisted(() => new Map<string, (event: unknown) => void>());
beforeEach(() => {
  host.cursor = 0; host.slots = []; host.effects = []; host.cleanups = []; listeners.clear();
  vi.stubGlobal("window", { confirm: () => true });
  vi.stubGlobal("document", { addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn), removeEventListener: (type: string) => listeners.delete(type) });
});
afterEach(() => { host.cleanups.forEach(cleanup => cleanup?.()); vi.unstubAllGlobals(); });
const assessmentActions = () => ({ addAssessment: vi.fn(), updateAssessment: vi.fn(), deleteAssessment: vi.fn(), convertInterviewToAssessment: vi.fn() });
function detailProps(): ComponentProps<typeof ApplicationDetailPanel> {
  return {
    application, assessments: [], assessmentActions: assessmentActions(), activities: [], contacts: [], coverLetters: [], interviews: [], resumes: [],
    coverLetterActionError: "", resumeActionError: "", workingResumeId: null, workingCoverLetterId: null,
    enableDeleteActiveApplications: false, onArchive: vi.fn().mockResolvedValue({ ok: true }), onDelete: vi.fn().mockResolvedValue({ ok: true }), onRestore: vi.fn().mockResolvedValue({ ok: true }),
    onClose: vi.fn(), onAddInterview: vi.fn(), onDeleteInterview: vi.fn(), onUpdate: vi.fn(), onUpdateInterview: vi.fn(),
    onDownloadCoverLetter: vi.fn(), onDownloadResume: vi.fn(), onPreviewResume: vi.fn(), onPreviewCoverLetter: vi.fn(),
  };
}
it("shows a rejected edit at the top of the panel, not under documents nobody changed (#410)", async () => {
  const props = { ...detailProps(), onUpdate: vi.fn().mockResolvedValue({ ok: false, error: "The year 1026 looks like a mistake." }) };
  const view = () => render(() => ApplicationDetailPanel(props));
  call(button(view(), "Edit").props.onClick);
  const setDraft = named(view(), "EditForm").props.setDraft;
  call(setDraft, (draft: object) => ({ ...draft, dateApplied: "1026-12-03" }));
  const alert = () => alertText(view());
  await call(button(view(), "Save").props.onClick);
  expect(alert()).toBe("The year 1026 looks like a mistake.");
  expect(named(view(), "EditForm").props).toMatchObject({ resumeUploadError: "", coverLetterUploadError: "" });
});
it("closes past a clean inline editor, asks before dropping a changed one and waits for a save (#306)", () => {
  const props = detailProps(); const view = () => render(() => ApplicationDetailPanel(props));
  let tree = view(); const read = named(tree, "ReadOnlyDetails");
  call(read.props.onInterviewEditingChange, "clean"); call(read.props.onAssessmentEditingChange, "dirty"); tree = view();
  expect(button(tree, "Edit").props.disabled).toBe(true); expect(button(tree, "Close").props.disabled).toBe(false);
  expect(text(tree)).not.toContain("Save or cancel");
  call(tree.props.onRequestClose); tree = view(); expect(props.onClose).not.toHaveBeenCalled();
  call(named(tree, "UnsavedChangesDialog").props.onCancel); tree = view(); expect(named(tree, "UnsavedChangesDialog")).toBeUndefined();
  call(read.props.onAssessmentEditingChange, "saving"); tree = view(); expect(button(tree, "Close").props.disabled).toBe(true);
  call(tree.props.onRequestClose); expect(named(view(), "UnsavedChangesDialog")).toBeUndefined(); expect(props.onClose).not.toHaveBeenCalled();
  call(read.props.onAssessmentEditingChange, "dirty"); call(view().props.onRequestClose);
  call(named(view(), "UnsavedChangesDialog").props.onConfirm); expect(props.onClose).toHaveBeenCalledTimes(1);
  call(read.props.onAssessmentEditingChange, "closed"); call(view().props.onRequestClose); expect(props.onClose).toHaveBeenCalledTimes(2);
});
it("reports an interview draft through a pending/failed save and only releases it on explicit Cancel", async () => {
  let resolve!: (value: unknown) => void; const pending = new Promise(resolvePromise => { resolve = resolvePromise; });
  const props: ComponentProps<typeof InterviewsSection> = { application, interviews: [], onEditingChange: vi.fn(), onAdd: vi.fn().mockReturnValue(pending), onUpdate: vi.fn(), onDelete: vi.fn(), onConvert: vi.fn() };
  const view = () => render(() => InterviewsSection(props));
  call(button(view(), "Add interview").props.onClick); let tree = view(); let form = named(tree, "InterviewForm");
  expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["clean"]);
  call(form.props.onChange, { ...(form.props.draft as object), notes: "Keep this draft" }); tree = view(); form = named(tree, "InterviewForm");
  expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["dirty"]);
  call(form.props.onSave); tree = view(); form = named(tree, "InterviewForm"); expect(form.props.isSaving).toBe(true);
  call(form.props.onCancel); expect((named(view(), "InterviewForm").props.draft as { notes: string }).notes).toBe("Keep this draft");
  resolve({ ok: false, error: "Offline" }); await Promise.resolve(); await Promise.resolve(); tree = view();
  expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["dirty"]); form = named(tree, "InterviewForm");
  expect((form.props.draft as { notes: string }).notes).toBe("Keep this draft"); call(form.props.onCancel); view();
  expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["closed"]);
});
it("disables the interview cards' actions while a draft is open, so it cannot be replaced (#408)", () => {
  const props: ComponentProps<typeof InterviewsSection> = { application, interviews: [interview(1), interview(2)], onAdd: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onConvert: vi.fn() };
  const view = () => render(() => InterviewsSection(props));
  const actions = () => elements(view()).filter(e => typeof e.type === "function" && e.type.name === "InterviewCard")
    .flatMap(card => elements(call(card.type, card.props)))
    .filter(e => e.type === "button" && /Edit|Delete|Convert/.test(`${String(e.props["aria-label"])} ${text(e.props.children)}`));
  const disabled = () => actions().map(action => action.props.disabled);
  expect(disabled()).toEqual(Array(6).fill(false));
  call(actions()[0].props.onClick); expect(disabled()).toEqual(Array(6).fill(true));
  call(named(view(), "InterviewForm").props.onCancel); expect(disabled()).toEqual(Array(6).fill(false));
  call(button(view(), "Add interview").props.onClick); expect(disabled()).toEqual(Array(6).fill(true));
});
it("keeps an assessment editor registered until its explicit Cancel", () => {
  const props: ComponentProps<typeof AssessmentsSection> = { application, assessments: [], assessmentActions: assessmentActions(), onEditingChange: vi.fn() };
  const view = () => render(() => AssessmentsSection(props));
  call(button(view(), "Add assessment").props.onClick); let tree = view(); expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["clean"]);
  const name = elements(tree).find(e => e.type === "input" && e.props.value === "")!; call(name.props.onChange, { target: { value: "Keep my assessment" } });
  tree = view(); expect(elements(tree).some(e => e.type === "input" && e.props.value === "Keep my assessment")).toBe(true);
  expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["dirty"]);
  call(button(tree, "Cancel").props.onClick); view(); expect((props.onEditingChange as Mock).mock.lastCall).toEqual(["closed"]);
});
// The second null ref slot is the trigger, declared after the menu wrapper.
function triggerFocus() {
  const refs = host.slots.filter(s => s && typeof s === "object" && "current" in s) as { current: unknown }[];
  const focus = vi.fn(); refs[1].current = { focus }; return focus;
}
function openActions(props: ComponentProps<typeof ApplicationDetailPanel>) {
  call(button(render(() => ApplicationDetailPanel(props)), "More actions").props.onClick);
  return render(() => ApplicationDetailPanel(props));
}
it("archives an active application from the detail actions menu and closes the menu", () => {
  const props = detailProps(); let tree = render(() => ApplicationDetailPanel(props));
  expect(button(tree, "Archive")).toBeUndefined();
  tree = openActions(props); expect(button(tree, "More actions").props["aria-expanded"]).toBe(true);
  const focus = triggerFocus();
  call(button(tree, "Archive").props.onClick); expect(props.onArchive).toHaveBeenCalledWith(application.id);
  expect(focus).toHaveBeenCalled();
  expect(button(tree, "Restore")).toBeUndefined(); expect(button(tree, "Delete")).toBeUndefined();
  expect(button(render(() => ApplicationDetailPanel(props)), "Archive")).toBeUndefined();
});
// Answers the in-app confirm opened by the last click.
async function answerConfirm(confirmed: boolean) {
  const request = getOpenDialog();
  if (request?.kind !== "confirm") throw new Error("No confirm dialog open");
  request.resolve(confirmed);
  await new Promise(resolve => setTimeout(resolve));
}
it("restores and deletes an archived application after confirmation", async () => {
  const props = { ...detailProps(), application: { ...application, archivedAt: "2026-10-01T00:00:00.000Z" } };
  let tree = openActions(props); expect(button(tree, "Archive")).toBeUndefined();
  call(button(tree, "Restore").props.onClick); expect(props.onRestore).toHaveBeenCalledWith(application.id);
  tree = openActions(props);
  call(button(tree, "Delete").props.onClick); await answerConfirm(false); expect(props.onDelete).not.toHaveBeenCalled();
  tree = openActions(props);
  call(button(tree, "Delete").props.onClick); await answerConfirm(true); expect(props.onDelete).toHaveBeenCalledWith(application.id);
});
it("offers active deletion only when it is enabled in Settings", async () => {
  expect(button(openActions(detailProps()), "Delete")).toBeUndefined();
  host.slots = [];
  const props = { ...detailProps(), enableDeleteActiveApplications: true };
  call(button(openActions(props), "Delete").props.onClick); await answerConfirm(true);
  expect(props.onDelete).toHaveBeenCalledWith(application.id);
});
const actionsWrapper = (tree: unknown) => elements(tree).find(e => e.type === "div" && typeof e.props.onKeyDown === "function" && e.props.role !== "menu")!;
const escape = () => ({ key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() });
it("closes only the actions menu on Escape, leaving the detail panel to handle Escape otherwise", () => {
  const props = detailProps(); const tree = openActions(props);
  const focus = triggerFocus(); const open = escape(); call(actionsWrapper(tree).props.onKeyDown, open);
  expect(open.preventDefault).toHaveBeenCalled(); expect(open.stopPropagation).toHaveBeenCalled(); expect(focus).toHaveBeenCalled();
  const closed = render(() => ApplicationDetailPanel(props));
  expect(button(closed, "More actions").props["aria-expanded"]).toBe(false);
  // With the menu closed, Escape bubbles to the dialog's own close guard.
  const next = escape(); call(actionsWrapper(closed).props.onKeyDown, next);
  expect(next.stopPropagation).not.toHaveBeenCalled();
});
it("closes the actions menu when a pointer or focus moves outside it, but not inside it", () => {
  const props = detailProps(); openActions(props);
  // The first null ref slot is the menu wrapper, declared before the trigger ref.
  const inside = { target: "inside" }; const ref = host.slots.find(s => s && typeof s === "object" && "current" in s && (s as { current: unknown }).current === null) as { current: unknown };
  ref.current = { contains: (node: unknown) => node === inside.target };
  listeners.get("pointerdown")!(inside);
  expect(button(render(() => ApplicationDetailPanel(props)), "More actions").props["aria-expanded"]).toBe(true);
  listeners.get("focusin")!(inside);
  expect(button(render(() => ApplicationDetailPanel(props)), "More actions").props["aria-expanded"]).toBe(true);
  listeners.get("pointerdown")!({ target: "outside" });
  expect(button(render(() => ApplicationDetailPanel(props)), "More actions").props["aria-expanded"]).toBe(false);
  expect(listeners.size).toBe(0);
  openActions(props); listeners.get("focusin")!({ target: "outside" });
  expect(button(render(() => ApplicationDetailPanel(props)), "More actions").props["aria-expanded"]).toBe(false);
});
it("blocks repeat header actions while one is pending and shows its failure in the panel", async () => {
  let resolve!: (value: unknown) => void;
  const props = { ...detailProps(), onArchive: vi.fn().mockReturnValue(new Promise(resolvePromise => { resolve = resolvePromise; })) };
  call(button(openActions(props), "Archive").props.onClick);
  let tree = render(() => ApplicationDetailPanel(props));
  expect(button(tree, "Archive")).toBeUndefined(); expect(button(tree, "Edit").props.disabled).toBe(true);
  expect(button(tree, "Close").props.disabled).toBe(true); call(tree.props.onRequestClose); expect(props.onClose).not.toHaveBeenCalled();
  expect(button(openActions(props), "Archive").props.disabled).toBe(true);
  resolve({ ok: false, error: "Archive could not be saved." }); await Promise.resolve(); await Promise.resolve();
  tree = render(() => ApplicationDetailPanel(props));
  expect(button(tree, "Archive").props.disabled).toBe(false); expect(props.onArchive).toHaveBeenCalledTimes(1);
  expect(elements(tree).some(e => e.props.role === "alert" && text(e.props.children) === "Archive could not be saved.")).toBe(true);
});
it("disables the actions menu while a nested editor is open and hides it while editing", () => {
  const props = detailProps(); let tree = render(() => ApplicationDetailPanel(props));
  call(named(tree, "ReadOnlyDetails").props.onInterviewEditingChange, "clean"); tree = render(() => ApplicationDetailPanel(props));
  expect(button(tree, "More actions").props.disabled).toBe(true);
  call(named(tree, "ReadOnlyDetails").props.onInterviewEditingChange, "closed"); tree = render(() => ApplicationDetailPanel(props));
  call(button(tree, "Edit").props.onClick); tree = render(() => ApplicationDetailPanel(props));
  expect(button(tree, "More actions")).toBeUndefined();
});
it("returns focus to the trigger when the trigger closes the menu", () => {
  const props = detailProps(); const tree = openActions(props); const focus = triggerFocus();
  call(button(tree, "More actions").props.onClick);
  expect(focus).toHaveBeenCalled();
  expect(button(render(() => ApplicationDetailPanel(props)), "More actions").props["aria-expanded"]).toBe(false);
});
it("changes the status from the phone header through the guarded header action", async () => {
  let resolve!: (value: unknown) => void;
  const props = { ...detailProps(), onUpdate: vi.fn().mockReturnValue(new Promise(resolvePromise => { resolve = resolvePromise; })) };
  const picker = (tree: unknown) => elements(tree).find(e => e.type === "select" && e.props.className?.toString().includes("field-control h-11"))!;
  let tree = render(() => ApplicationDetailPanel(props));
  expect(picker(tree).props.value).toBe(application.status);
  call(picker(tree).props.onChange, { target: { value: "Offered" } });
  expect(props.onUpdate).toHaveBeenCalledWith(application.id, { status: "Offered" });
  tree = render(() => ApplicationDetailPanel(props));
  // The choice stays shown and focusable while saving, and a second change waits.
  expect(picker(tree).props.value).toBe("Offered");
  expect(picker(tree).props.disabled).toBe(false);
  call(picker(tree).props.onChange, { target: { value: "Rejected" } });
  expect(props.onUpdate).toHaveBeenCalledTimes(1);
  resolve({ ok: false, error: "Status could not be saved." });
  for (let i = 0; i < 4; i++) await Promise.resolve();
  tree = render(() => ApplicationDetailPanel(props));
  expect(picker(tree).props.value).toBe(application.status);
  expect(elements(tree).some(e => e.props.role === "alert" && text(e.props.children) === "Status could not be saved.")).toBe(true);
  call(named(tree, "ReadOnlyDetails").props.onInterviewEditingChange, "clean");
  expect(picker(render(() => ApplicationDetailPanel(props))).props.disabled).toBe(true);
});
function bellProps(): ComponentProps<typeof NotificationBell> {
  const notification = {
    application, applicationId: application.id, body: "Example / Due soon", group: "followups", id: "follow-up",
    severity: "due_soon", sortAt: 0, title: `Follow up on ${application.jobTitle}`, type: "follow_up", dueAt: "2026-11-04",
  } as ReminderNotification;
  return {
    grouped: false, notifications: [notification], onDismiss: vi.fn(), onMarkOpened: vi.fn(), onOpenApplication: vi.fn(),
    onUpdateApplication: vi.fn(), onUpdateAssessment: vi.fn(), onUpdateInterview: vi.fn(),
  };
}
function openBell(props: ComponentProps<typeof NotificationBell>, phone: boolean) {
  vi.stubGlobal("window", { confirm: () => true, matchMedia: () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }) });
  const tree = render(() => NotificationBell(props));
  call(elements(tree).find(e => e.props.title === "Notifications")!.props.onClick);
  return render(() => NotificationBell(props));
}
it("keeps the bell open while a dialog it opened is clicked, and closes on other outside clicks", () => {
  const props = bellProps(); openBell(props, false);
  const panel = host.slots[1] as { current: unknown };
  const dateDialog = {};
  panel.current = { contains: (node: unknown) => node === "inside" };
  vi.stubGlobal("Element", class { closest() { return dateDialog; } });
  const inDateDialog = new (globalThis as unknown as { Element: new () => object }).Element();
  listeners.get("pointerdown")!({ target: inDateDialog });
  expect(elements(render(() => NotificationBell(props))).some(e => e.props.role === "dialog")).toBe(true);
  listeners.get("pointerdown")!({ target: "outside" });
  expect(elements(render(() => NotificationBell(props))).some(e => e.props.role === "dialog")).toBe(false);
});
it("keeps the date dialog open and returns nothing when Save is pressed with an invalid date", async () => {
  let settled = false;
  void askFollowUpDate({ followUpNeeded: true }).then(() => { settled = true; });
  const request = getOpenDialog();
  const dateDialog = render(() => AppDialogs()) as unknown as Element;
  const submit = () => call(elements(render(() => call(dateDialog.type, dateDialog.props))).find(e => e.type === "form")!.props.onSubmit, { preventDefault() {} });
  submit();
  await Promise.resolve();
  const tree = render(() => call(dateDialog.type, dateDialog.props));
  expect(text(tree)).toContain("A follow-up date is required");
  expect(getOpenDialog()).toBe(request);
  expect(settled).toBe(false);
});
it("clears the document file input as soon as a file is picked, so the same file can be picked again", () => {
  const onUploadResume = vi.fn().mockRejectedValue(new Error("Network error"));
  const tree = render(() => ResumesPage({ applications: [], getResumeFile: vi.fn(), onDeleteResume: vi.fn(), onUpdateResume: vi.fn(), onUploadResume, resumes: [] }));
  const input = elements(tree).find(e => e.type === "input" && e.props.type === "file")!;
  const file = { name: "resume.pdf" };
  const event = { currentTarget: { value: "C:\\fakepath\\resume.pdf" }, target: { files: [file] } };
  call(input.props.onChange, event);
  expect(onUploadResume).toHaveBeenCalledWith(file, expect.anything(), false);
  expect(event.currentTarget.value).toBe("");
});
it("hides a plain notice after a few seconds but keeps one with Undo until it is used or dismissed (#318)", () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  showNotice("Restored “Data Intern”.");
  render(() => AppNotice({ page: "applications" }));
  vi.advanceTimersByTime(8000);
  expect(getNotice()).toBeNull();

  host.cursor = 0; host.slots = []; host.effects = []; host.cleanups = [];
  showNotice("Archived “Data Intern”.", { label: "Undo", onClick: vi.fn() });
  render(() => AppNotice({ page: "applications" }));
  vi.advanceTimersByTime(60_000);
  expect(getNotice()?.message).toBe("Archived “Data Intern”.");
});
it("drops a notice when you change pages, so it can't cover the next page's buttons (#318)", () => {
  host.cursor = 0; host.slots = []; host.effects = []; host.cleanups = [];
  showNotice("Archived “Data Intern”.", { label: "Undo", onClick: vi.fn() });
  render(() => AppNotice({ page: "applications" }));
  render(() => AppNotice({ page: "applications" }));
  expect(getNotice()?.message).toBe("Archived “Data Intern”.");
  render(() => AppNotice({ page: "settings" }));
  expect(getNotice()).toBeNull();
});
it("opens a full-screen notifications panel on phones and marks reminders opened", () => {
  const props = bellProps(); const tree = openBell(props, true);
  const panel = named(tree, "NativeModal");
  expect(props.onMarkOpened).toHaveBeenCalledTimes(1);
  expect(panel.props.className).toContain("fixed inset-0");
  expect(panel.props.className).toContain("pt-[env(safe-area-inset-top)]");
  expect(elements(tree).some(e => e.props.role === "dialog" && e.props["aria-label"] === "Notifications")).toBe(false);
  const close = elements(panel).find(e => e.props["aria-label"] === "Close notifications")!;
  expect(close.props["data-initial-focus"]).toBe(true);
  call(panel.props.onRequestClose);
  expect(named(render(() => NotificationBell(props)), "NativeModal")).toBeUndefined();
});
it("keeps notification actions working from the phone panel", () => {
  const props = bellProps(); let tree = openBell(props, true);
  const item = named(tree, "NotificationItem");
  call(item.props.onDismiss, "follow-up"); expect(props.onDismiss).toHaveBeenCalledWith("follow-up");
  call(item.props.onOpenApplication, application.id);
  expect(props.onOpenApplication).toHaveBeenCalledWith(application.id);
  tree = render(() => NotificationBell(props));
  expect(named(tree, "NativeModal")).toBeUndefined();
});
it("gives the detail panel and phone notifications their breakpoint focus fallbacks (#217)", () => {
  const row = { getClientRects: () => [{}] };
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("document", { ...document, querySelectorAll: (selector: string) =>
    selector === `[data-application-id="${application.id}"]` ? [row] : [] });
  const detail = render(() => ApplicationDetailPanel(detailProps()));
  expect(call(detail.props.fallbackFocus)).toBe(row);
  expect(named(openBell(bellProps(), true), "NativeModal").props.fallbackFocus).toBe(findVisibleNotificationsBell);
});
it("keeps the anchored popover on tablets and desktops", () => {
  const tree = openBell(bellProps(), false);
  expect(named(tree, "NativeModal")).toBeUndefined();
  const popover = elements(tree).find(e => e.props.role === "dialog" && e.props["aria-label"] === "Notifications")!;
  expect(popover.props.className).toContain("absolute right-0 top-12");
  expect(popover.props.className).not.toContain("max-md:");
});
it("closes the notifications panel when the layout crosses the phone breakpoint", () => {
  const props = bellProps(); openBell(props, true);
  expect(named(render(() => NotificationBell(props)), "NativeModal")).toBeDefined();
  // The breakpoint listener reports a wider screen.
  // The open flag is the first true slot; the phone flag is the last one.
  const isPhoneSlot = host.slots.lastIndexOf(true);
  expect(isPhoneSlot).toBeGreaterThan(host.slots.indexOf(true));
  host.slots[isPhoneSlot] = false;
  render(() => NotificationBell(props));
  const tree = render(() => NotificationBell(props));
  expect(named(tree, "NativeModal")).toBeUndefined();
  expect(elements(tree).some(e => e.props.role === "dialog")).toBe(false);
});
it("closes the phone More sheet when the layout crosses the phone breakpoint", () => {
  vi.stubGlobal("window", { confirm: () => true, matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const props = {
    children: null, currentView: "applications", enableBetaAnalytics: false, enableNotificationBell: false, groupedNotifications: false,
    navigationDisplayMode: "side", notifications: [], onDismissNotification: vi.fn(), onMarkNotificationsOpened: vi.fn(),
    onOpenApplicationFromNotification: vi.fn(), onPrimaryAction: vi.fn(), onUpdateApplication: vi.fn(), onUpdateAssessment: vi.fn(),
    onUpdateInterview: vi.fn(), onViewChange: vi.fn(),
  } as ComponentProps<typeof AppShell>;
  let tree = render(() => AppShell(props));
  call(named(tree, "BottomNavigation").props.onOpenMore);
  tree = render(() => AppShell(props));
  expect(named(tree, "MorePanel")).toBeDefined();
  // The More flag is the first true slot; the phone flag is the one after it.
  const isMoreSlot = host.slots.indexOf(true);
  const isPhoneSlot = host.slots.indexOf(true, isMoreSlot + 1);
  expect(isPhoneSlot).toBeGreaterThan(isMoreSlot);
  host.slots[isPhoneSlot] = false;
  render(() => AppShell(props));
  expect(named(render(() => AppShell(props)), "MorePanel")).toBeUndefined();
});
it.each([
  ["Filters", "MoreFiltersModal", "more-filters-title"],
  ["Columns", "ColumnsModal", "columns-title"],
])("opens the %s dialog as a native modal and closes it through the modal's request", (trigger, component, title) => {
  let tree = render(() => ApplicationsToolbar({}));
  const opener = trigger === "Columns"
    ? named(tree, "ColumnsButton")
    : elements(tree).find(e => e.type === "button" && text(e.props.children).trim().startsWith(trigger))!;
  call(opener.props.onClick);
  tree = render(() => ApplicationsToolbar({}));
  const dialog = named(tree, component);
  // NativeModal (showModal) moves focus in, contains it, makes the page inert
  // and returns focus to the trigger on close.
  // Give the dialog its own state slots after the toolbar's.
  host.cursor = host.slots.length;
  const modal = (dialog.type as (props: unknown) => Element)(dialog.props);
  expect((modal.type as { name: string }).name).toBe("NativeModal");
  expect(modal.props.labelledBy).toBe(title);
  call(modal.props.onRequestClose);
  expect(named(render(() => ApplicationsToolbar({})), component)).toBeUndefined();
});
it("returns Columns focus to the Filters button when the Columns buttons are hidden", () => {
  let tree = render(() => ApplicationsToolbar({}));
  call(named(tree, "ColumnsButton").props.onClick);
  tree = render(() => ApplicationsToolbar({}));
  const filters = elements(tree).find(e => e.type === "button" && text(e.props.children).trim().startsWith("Filters"))!;
  const filtersButton = { focus: vi.fn() };
  // React 18 keeps the ref on the element; React 19 moves it into props.
  const ref = (filters.props.ref ?? (filters as unknown as { ref: unknown }).ref) as { current: unknown };
  ref.current = filtersButton;
  const dialog = named(tree, "ColumnsModal");
  expect(call(dialog.props.fallbackFocus)).toBe(filtersButton);
  // NativeModal only uses the fallback when the opener is no longer rendered.
  host.cursor = host.slots.length;
  const modal = (dialog.type as (props: unknown) => Element)(dialog.props);
  expect(modal.props.fallbackFocus).toBe(dialog.props.fallbackFocus);
});
it("resets column sizes from Columns without applying or closing its visibility draft", () => {
  const onResetColumnWidths = vi.fn();
  const onColumnVisibilityChange = vi.fn();
  const props = { onResetColumnWidths, onColumnVisibilityChange };
  let tree = render(() => ApplicationsToolbar(props));
  call(named(tree, "ColumnsButton").props.onClick);
  tree = render(() => ApplicationsToolbar(props));
  const dialog = named(tree, "ColumnsModal");
  host.cursor = host.slots.length;
  const modal = (dialog.type as (props: unknown) => Element)(dialog.props);
  call(button(modal, "Reset column sizes").props.onClick);
  expect(onResetColumnWidths).toHaveBeenCalledTimes(1);
  expect(onColumnVisibilityChange).not.toHaveBeenCalled();
  expect(named(render(() => ApplicationsToolbar(props)), "ColumnsModal")).toBeDefined();
  const resetModal = (dialog.type as (props: unknown) => Element)(dialog.props);
  expect(button(resetModal, "Column sizes reset")).toBeDefined();
});
it("sizes an active phone form to the visible viewport and stops listening when inactive", () => {
  const listeners = new Map<string, () => void>();
  const visual = { height: 400, offsetTop: 0, scale: 1, addEventListener: (type: string, fn: () => void) => listeners.set(type, fn), removeEventListener: (type: string) => listeners.delete(type) };
  const focused = { scrollIntoView: vi.fn() };
  vi.stubGlobal("HTMLElement", class {});
  Object.setPrototypeOf(focused, (globalThis as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype);
  vi.stubGlobal("document", { activeElement: focused });
  vi.stubGlobal("window", { visualViewport: visual, requestAnimationFrame: (fn: () => void) => fn() });
  let active = true;
  const view = () => render(() => useVisibleViewportStyle(active));
  view();
  expect(view()).toEqual({ height: "calc(400px - env(safe-area-inset-top) - env(safe-area-inset-bottom))", transform: undefined });
  // The keyboard opens and Safari scrolls the visual viewport.
  visual.height = 300; visual.offsetTop = 120; listeners.get("resize")!();
  expect(view()).toEqual({ height: "calc(300px - env(safe-area-inset-top) - env(safe-area-inset-bottom))", transform: "translateY(120px)" });
  expect(focused.scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" });
  // Safari scrolls the visual viewport without resizing it.
  visual.offsetTop = 60; listeners.get("scroll")!();
  expect(view()).toEqual({ height: "calc(300px - env(safe-area-inset-top) - env(safe-area-inset-bottom))", transform: "translateY(60px)" });
  // A pinch-zoom leaves the form as it was.
  visual.scale = 2; visual.height = 150; listeners.get("resize")!();
  expect(view()?.height).toBe("calc(300px - env(safe-area-inset-top) - env(safe-area-inset-bottom))");
  active = false; view();
  expect(view()).toBeUndefined();
  expect(listeners.size).toBe(0);
});
it("shows labelled Save and Cancel in the edit footer at every width and only Close in the header (#312)", () => {
  const props = detailProps(); let tree = render(() => ApplicationDetailPanel(props));
  call(button(tree, "Edit").props.onClick); tree = render(() => ApplicationDetailPanel(props));
  const footer = elements(tree).find(e => e.type === "footer")!;
  const header = elements(tree).find(e => e.type === "header")!;
  expect(footer.props.className).not.toContain("md:hidden");
  expect(button(footer, "Cancel")).toBeDefined(); expect(button(footer, "Save")).toBeDefined();
  expect(elements(header).filter(e => e.type === "button").map(e => text(e.props.children).trim())).toEqual(["Close"]);
});

// #228: after the last interview or assessment goes, the detail panel offers a
// status change. Keep status is the default; confirming saves with a baseline.
describe("status prompt after removing the last interview or assessment (#228)", () => {
  const assessment = (id: string): Assessment => ({
    id, applicationId: application.id, number: 1, type: "coding", proctored: "unknown",
    progress: "not-started", result: "unknown", createdAt: application.createdAt, updatedAt: application.updatedAt,
  });
  let addButtons: { focus: Mock; getClientRects: () => object[] }[] = [];
  beforeEach(() => {
    addButtons = [];
    vi.stubGlobal("document", { ...document, querySelectorAll: (selector: string) =>
      selector.startsWith("[data-stage-add=") ? addButtons : [] });
  });
  function setup(overrides: Partial<ComponentProps<typeof ApplicationDetailPanel>> = {}) {
    const props = { ...detailProps(), ...overrides };
    // Like the store, a successful action publishes the remaining records first.
    props.onDeleteInterview = vi.fn(async (id: string) => {
      props.interviews = props.interviews.filter((item) => item.id !== id);
      return { ok: true as const, value: undefined };
    });
    props.onUpdate = vi.fn().mockResolvedValue({ ok: true });
    props.assessmentActions = { ...assessmentActions(),
      deleteAssessment: vi.fn(async (id: string) => {
        props.assessments = props.assessments.filter((item) => item.id !== id);
        return { ok: true as const, value: undefined };
      }),
      convertInterviewToAssessment: vi.fn(async (id: string) => {
        props.interviews = props.interviews.filter((item) => item.id !== id);
        props.assessments = [...props.assessments, assessment(id)];
        return { ok: true as const, value: assessment(id) };
      }) };
    // Run the panel and its read-only details with stable hook slots.
    const view = () => render(() => {
      const details = named(ApplicationDetailPanel(props), "ReadOnlyDetails");
      return (details.type as (value: unknown) => unknown)(details.props);
    });
    const prompt = () => named(view(), "UnsavedChangesDialog");
    const deleteInterview = (id: string) => call(named(view(), "InterviewsSection").props.onDelete, id);
    const deleteAssessment = (id: string) =>
      call((named(view(), "AssessmentsSection").props.assessmentActions as AssessmentActions).deleteAssessment, id);
    return { props, view, prompt, deleteInterview, deleteAssessment };
  }

  it("offers Awaiting Response after the last interview is deleted, and Keep status changes nothing", async () => {
    const { props, prompt, deleteInterview } = setup({ interviews: [interview(1)] });
    await deleteInterview("round-1");
    expect(prompt().props).toMatchObject({ title: "Change status?", cancelLabel: "Keep status", confirmLabel: "Change status" });
    expect(prompt().props.body).toContain("from Interviewing back to Awaiting Response");
    call(prompt().props.onCancel);
    expect(prompt()).toBeUndefined();
    expect(props.onUpdate).not.toHaveBeenCalled();
  });

  it("saves the suggested status against the application as shown in the prompt", async () => {
    const { props, prompt, deleteInterview } = setup({ interviews: [interview(1)], assessments: [assessment("oa-1")] });
    await deleteInterview("round-1");
    expect(prompt().props.body).toContain("back to Online Assessment");
    await call(prompt().props.onConfirm);
    expect(props.onUpdate).toHaveBeenCalledWith(application.id, { status: "Online Assessment" }, undefined, undefined, application);
    expect(prompt()).toBeUndefined();
  });

  it("shows the error when the status change is rejected, for example by a conflict", async () => {
    const { props, view, prompt, deleteInterview } = setup({ interviews: [interview(1)] });
    (props.onUpdate as Mock).mockResolvedValue({ ok: false, error: "Status changed in another session." });
    await deleteInterview("round-1");
    call(prompt().props.onConfirm); await Promise.resolve(); await Promise.resolve();
    expect(alertText(view())).toBe("Status changed in another session.");
    // A conflict loads the other session's status; the error stays until the next attempt.
    props.application = { ...application, status: "Offered" };
    expect(elements(view()).find(e => e.props.role === "alert")).toBeDefined();
  });

  it("returns focus to the section's add button before the prompt opens", async () => {
    const { prompt, deleteInterview } = setup({ interviews: [interview(1)] });
    const hidden = { focus: vi.fn(), getClientRects: () => [] }, visible = { focus: vi.fn(), getClientRects: () => [{}] };
    addButtons = [hidden, visible];
    await deleteInterview("round-1");
    expect(visible.focus).toHaveBeenCalled(); expect(hidden.focus).not.toHaveBeenCalled();
    expect(prompt()).toBeDefined();
  });

  it("does not prompt while another interview remains, or when the delete fails", async () => {
    const { prompt, deleteInterview } = setup({ interviews: [interview(1), interview(2)] });
    await deleteInterview("round-1");
    expect(prompt()).toBeUndefined();
    const single = setup({ interviews: [interview(1)] });
    single.props.onDeleteInterview = vi.fn().mockResolvedValue({ ok: false, error: "Conflict" });
    await single.deleteInterview("round-1");
    expect(single.prompt()).toBeUndefined();
  });

  it("drops the prompt when the status changes elsewhere, so it can't come back on its own", async () => {
    const { props, prompt, deleteInterview } = setup({ interviews: [interview(1)] });
    await deleteInterview("round-1");
    expect(prompt()).toBeDefined();
    props.application = { ...application, status: "Rejected" };
    expect(prompt()).toBeUndefined();
    // Later the user sets Interviewing by hand, with no interviews left.
    props.application = application;
    expect(prompt()).toBeUndefined();
  });

  it("offers Online Assessment after converting the last interview (R9)", async () => {
    const { props, view, prompt } = setup({ interviews: [interview(1)] });
    await call(named(view(), "InterviewsSection").props.onConvert, "round-1");
    expect(props.assessmentActions.convertInterviewToAssessment).toHaveBeenCalledWith("round-1");
    expect(prompt().props.body).toContain("from Interviewing back to Online Assessment");
  });

  it("offers Awaiting Response after the last assessment is deleted while in Online Assessment", async () => {
    const { prompt, deleteAssessment } = setup({ application: { ...application, status: "Online Assessment" }, assessments: [assessment("oa-1")] });
    await deleteAssessment("oa-1");
    expect(prompt().props.body).toContain("No assessments remain");
    expect(prompt().props.body).toContain("back to Awaiting Response");
  });

  it("does not prompt after deleting an assessment while Interviewing", async () => {
    const { prompt, deleteAssessment } = setup({ assessments: [assessment("oa-1")] });
    await deleteAssessment("oa-1");
    expect(prompt()).toBeUndefined();
  });

  it.each(["Offered", "Accepted", "Rejected", "Withdrawn"] as const)("never prompts for %s", async (status) => {
    const { prompt, deleteInterview } = setup({ application: { ...application, status }, interviews: [interview(1)] });
    await deleteInterview("round-1");
    expect(prompt()).toBeUndefined();
  });
});

// #268: the Edit form exposes Salary / Pay through the existing draft wiring.
describe("Salary / Pay in the Edit form (#268)", () => {
  function setup() {
    const props = { ...detailProps(), application: { ...application, salary: "$30/hr" }, onUpdate: vi.fn().mockResolvedValue({ ok: true }) };
    const view = () => render(() => ApplicationDetailPanel(props));
    call(button(view(), "Edit").props.onClick);
    const salaryInput = () => {
      const form = named(view(), "EditForm");
      const field = elements(call(form.type, form.props)).find(e => typeof e.type === "function" && e.props.label === "Salary / Pay")!;
      return elements(field.props.children).find(e => e.type === "input")!;
    };
    const type = (value: string) => call(salaryInput().props.onChange, { target: { value } });
    return { props, view, salaryInput, type };
  }

  it("shows the current value", () => {
    expect(setup().salaryInput().props.value).toBe("$30/hr");
  });

  it("saves a changed value, trimmed like the Add form", () => {
    const { props, view, type } = setup();
    type("  $35/hr ");
    call(button(view(), "Save").props.onClick);
    expect((props.onUpdate as Mock).mock.calls[0][1]).toEqual({ salary: "$35/hr" });
  });

  it("writes nothing and leaves Edit when saved with no changes (#307)", () => {
    const { props, view } = setup();
    call(button(view(), "Save").props.onClick);
    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(named(view(), "EditForm")).toBeUndefined();
  });

  it("removes the value when cleared", () => {
    const { props, view, type } = setup();
    type("");
    call(button(view(), "Save").props.onClick);
    expect((props.onUpdate as Mock).mock.calls[0][1]).toEqual({ salary: undefined });
  });

  it("discards a salary edit on Cancel and prompts before closing with one", () => {
    const { props, view, salaryInput, type } = setup();
    type("$99/hr");
    call(button(view(), "Close").props.onClick);
    expect(named(view(), "UnsavedChangesDialog")).toBeDefined();
    call(named(view(), "UnsavedChangesDialog").props.onCancel);
    call(button(view(), "Cancel").props.onClick);
    expect(props.onUpdate).not.toHaveBeenCalled();
    call(button(view(), "Edit").props.onClick);
    expect(salaryInput().props.value).toBe("$30/hr");
  });
});

// #259: the Edit form uses the same sections, in the same order, as the Add form.
describe("Edit form sections (#259)", () => {
  it("groups every field under Role, Application, Documents, Follow-up and Other", () => {
    const props = { ...detailProps(), application: { ...application, status: "Offered" as const } };
    const view = () => render(() => ApplicationDetailPanel(props));
    call(button(view(), "Edit").props.onClick);
    const form = named(view(), "EditForm");
    const sections = elements(call(form.type, form.props))
      .filter(e => typeof e.type === "function" && (e.type as { name: string }).name === "FormSection")
      .map(section => ({
        title: section.props.title,
        labels: elements(section.props.children)
          .filter(e => typeof e.type === "function" && typeof e.props.label === "string")
          .map(e => e.props.label),
      }));

    expect(sections).toEqual([
      { title: "Role", labels: ["Job title", "Company", "Status", "Offer deadline", "Job description"] },
      {
        title: "Application",
        labels: ["Applied date", "Application URL", "Source", "Location", "Work mode", "Job type", "Role start date", "Role end date"],
      },
      { title: "Documents", labels: ["Resume", "Cover letter"] },
      { title: "Follow-up", labels: [] },
      { title: "Other", labels: ["Priority", "Salary / Pay", "Notes"] },
    ]);
  });
});

// The panel's inline text sections (notes and job description), with stable hook slots.
function setupInlineText(field: "notes" | "jobDescription", overrides: Partial<ComponentProps<typeof ApplicationDetailPanel>> = {}) {
  const props = {
    ...detailProps(),
    application: { ...application, notes: "Call Friday", jobDescription: "Build tools" },
    onUpdate: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
  const view = () => render(() => {
    const panel = ApplicationDetailPanel(props);
    const details = named(panel, "ReadOnlyDetails");
    const section = elements(call(details.type, details.props)).find(e => typeof e.type === "function" && e.type.name === "InlineTextSection" && e.props.field === field)!;
    return { panel, section: call(section.type, section.props) };
  });
  const section = () => view().section;
  const textarea = () => elements(section()).find(e => e.type === "textarea");
  const type = (value: string) => call(textarea()!.props.onChange, { target: { value } });
  return { props, view, section, textarea, type };
}

describe("Edit job description in the detail panel (#334)", () => {
  it("edits the description in place and saves only it, trimmed, or blank when cleared", async () => {
    const { props, section, textarea, type } = setupInlineText("jobDescription");
    call(button(section(), "Edit description").props.onClick);
    expect(textarea()!.props.value).toBe("Build tools");
    type("  Build internal tools  ");
    await call(button(section(), "Save description").props.onClick);
    expect(props.onUpdate).toHaveBeenCalledWith(
      application.id, { jobDescription: "Build internal tools" }, undefined, undefined, props.application,
    );
    call(button(section(), "Edit description").props.onClick);
    type("   ");
    await call(button(section(), "Save description").props.onClick);
    expect((props.onUpdate as Mock).mock.calls[1][1]).toEqual({ jobDescription: "" });
  });

  it("asks before closing the panel over a typed description", () => {
    const { props, view, section, type } = setupInlineText("jobDescription");
    call(button(section(), "Edit description").props.onClick);
    type("Unsaved");
    view();
    call(named(view().panel, "NativeModal").props.onRequestClose);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(named(view().panel, "UnsavedChangesDialog")).toBeDefined();
  });

  it("shows one quiet line instead of an empty box when there is no description or notes", () => {
    const empty = { application: { ...application, notes: undefined, jobDescription: "" } };
    expect(text(setupInlineText("jobDescription", empty).section())).toContain("No job description yet.");
    expect(text(setupInlineText("notes", empty).section())).toContain("No notes yet.");
    expect(elements(setupInlineText("notes", empty).section()).some(e => String(e.props.className).includes("bg-surface-raised"))).toBe(false);
  });
});

describe("Edit notes in the detail panel (#288)", () => {
  function setup(overrides: Partial<ComponentProps<typeof ApplicationDetailPanel>> = {}) {
    const { props, view, section, textarea, type } = setupInlineText("notes", overrides);
    const notesView = () => { const { panel, section: notes } = view(); return { panel, notes }; };
    return { props, view: notesView, notes: section, textarea, type };
  }

  it("edits the current notes in place and saves only the notes, trimmed", async () => {
    const { props, notes, textarea, type } = setup();
    call(button(notes(), "Edit notes").props.onClick);
    expect(textarea()!.props.value).toBe("Call Friday");
    expect(button(notes(), "Edit notes")).toBeUndefined();
    type("  Call Friday\nAsk about team  ");
    await call(button(notes(), "Save notes").props.onClick);
    expect(props.onUpdate).toHaveBeenCalledWith(
      application.id, { notes: "Call Friday\nAsk about team" }, undefined, undefined, props.application,
    );
    expect(textarea()).toBeUndefined();
  });

  it("removes the notes when cleared, and saves nothing when unchanged", async () => {
    const { props, notes, type } = setup();
    call(button(notes(), "Edit notes").props.onClick);
    await call(button(notes(), "Save notes").props.onClick);
    expect(props.onUpdate).not.toHaveBeenCalled();
    call(button(notes(), "Edit notes").props.onClick);
    type("");
    await call(button(notes(), "Save notes").props.onClick);
    expect((props.onUpdate as Mock).mock.calls[0][1]).toEqual({ notes: undefined });
  });

  it("asks before Cancel discards changed notes", () => {
    const { props, notes, textarea, type } = setup();
    call(button(notes(), "Edit notes").props.onClick);
    type("Changed");
    call(button(notes(), "Cancel").props.onClick);
    call(named(notes(), "UnsavedChangesDialog").props.onCancel);
    expect(textarea()!.props.value).toBe("Changed");
    call(button(notes(), "Cancel").props.onClick);
    call(named(notes(), "UnsavedChangesDialog").props.onConfirm);
    expect(textarea()).toBeUndefined();
    expect(props.onUpdate).not.toHaveBeenCalled();
  });

  it("closes without asking when nothing changed", () => {
    const { notes, textarea } = setup();
    call(button(notes(), "Edit notes").props.onClick);
    call(button(notes(), "Cancel").props.onClick);
    expect(named(notes(), "UnsavedChangesDialog")).toBeUndefined();
    expect(textarea()).toBeUndefined();
  });

  it("asks before closing over typed notes and closes over untouched ones (#306)", () => {
    const { props, view, notes, type } = setup();
    call(button(notes(), "Edit notes").props.onClick);
    type("Unsaved");
    view();
    call(named(view().panel, "NativeModal").props.onRequestClose);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(named(view().panel, "UnsavedChangesDialog")).toBeDefined();
    type("Call Friday");
    view();
    call(named(view().panel, "UnsavedChangesDialog").props.onCancel);
    call(named(view().panel, "NativeModal").props.onRequestClose);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("shows a rejected save and keeps the draft", async () => {
    const { props, notes, textarea, type } = setup();
    (props.onUpdate as Mock).mockResolvedValue({ ok: false, error: "Notes changed in another session." });
    call(button(notes(), "Edit notes").props.onClick);
    type("Mine");
    await call(button(notes(), "Save notes").props.onClick);
    expect(alertText(notes())).toBe("Notes changed in another session.");
    expect(textarea()!.props.value).toBe("Mine");
  });

  it("offers no Edit notes on an archived application", () => {
    const { notes } = setup({ application: { ...application, notes: "x", archivedAt: application.updatedAt } });
    expect(button(notes(), "Edit notes")).toBeUndefined();
  });
});

describe("Add contact in the detail panel (#287)", () => {
  const details = (props: ComponentProps<typeof ApplicationDetailPanel>) => render(() => {
    const element = named(ApplicationDetailPanel(props), "ReadOnlyDetails");
    return call(element.type, element.props);
  });

  it("opens the Contacts panel from the Contacts section", () => {
    const props = { ...detailProps(), onOpenContacts: vi.fn() };
    call(button(details(props), "Add contact").props.onClick);
    expect(props.onOpenContacts).toHaveBeenCalledTimes(1);
  });

  it("hides the button on archived applications and when nothing can open contacts", () => {
    const archived = { ...detailProps(), application: { ...application, archivedAt: application.updatedAt }, onOpenContacts: vi.fn() };
    expect(button(details(archived), "Add contact")).toBeUndefined();
    expect(button(details(detailProps()), "Add contact")).toBeUndefined();
  });
});

it("replaces cloud data from a backup only after the restore is confirmed", async () => {
  const counts = { applications: 2, contacts: 0, activities: 0, interviews: 0, assessments: 0, resumes: 0, resumeFiles: 0, coverLetters: 0, coverLetterFiles: 0 };
  const props = {
    cloudAccountEmail: "user@example.com", onExportApplicationsCsv: vi.fn(), onExportFullBackup: vi.fn(), onExportRecoveryBackup: vi.fn(),
    onImportFullBackup: vi.fn().mockResolvedValue(undefined), onPreviewBackupImport: vi.fn().mockResolvedValue({ current: counts, incoming: counts }),
    onResetSettings: vi.fn(), onUpdateSettings: vi.fn(), settings: DEFAULT_USER_SETTINGS, trackerDataBytes: 0,
  } as ComponentProps<typeof SettingsPage>;
  // Skip effects: the section tracker reads window scroll, which this host has none of.
  const view = () => { host.cursor = 0; const tree = SettingsPage(props); host.effects.length = 0; return tree; };
  const fileInput = elements(view()).find(e => e.type === "input" && e.props.type === "file")!;
  await call(fileInput.props.onChange, { target: { files: [new File(["{}"], "backup.json")] } });

  call(button(view(), "Replace cloud data").props.onClick); await answerConfirm(false);
  expect(props.onImportFullBackup).not.toHaveBeenCalled();
  call(button(view(), "Replace cloud data").props.onClick); await answerConfirm(true);
  expect(props.onImportFullBackup).toHaveBeenCalledTimes(1);
});

it("shows a failed contact delete on the contact's card until the next action (#411)", async () => {
  const onDeleteContact = vi.fn().mockResolvedValue({ ok: false, error: "Contact changed in another session." });
  const contact = { id: "c1", applicationId: application.id, name: "Sam", createdAt: "", updatedAt: "" };
  const onUpdateContact = vi.fn().mockResolvedValue({ ok: false, error: "Could not save." });
  const card = () => render(() => {
    const element = named(ContactsPanel({
      application, contacts: [contact], displayMode: "modal", onAddContact: vi.fn(), onClose: vi.fn(),
      onDeleteContact, onUpdateContact,
    }), "ContactCard");
    return call(element.type, element.props);
  });
  const alert = () => alertText(card());
  const press = (label: string) => elements(card()).find(e => e.type === "button" && text(e.props.children).trim() === label)!.props.onClick;

  call(press("Delete contact")); await answerConfirm(false);
  expect(onDeleteContact).not.toHaveBeenCalled();
  call(press("Delete contact")); await answerConfirm(true);
  expect(alert()).toBe("Contact changed in another session.");
  expect(named(card(), "LinkifiedText")).toBeDefined(); // An expired sign-in's link must work here (#371).

  call(press("Edit contact"));
  expect(alert()).toBeUndefined();
  await call(press("Confirm contact edit"));
  expect(alert()).toBe("Could not save.");
  call(press("Cancel contact edit"));
  expect(alert()).toBeUndefined();
  onDeleteContact.mockResolvedValue({ ok: true });
  call(press("Delete contact")); await answerConfirm(true);
  expect(onDeleteContact).toHaveBeenCalledTimes(2);
  expect(alert()).toBeUndefined();
});

it("allows one contact edit at a time and never closes over it (#412)", () => {
  const contact = (id: string) => ({ id, applicationId: application.id, name: id, createdAt: "", updatedAt: "" });
  const props = {
    application, contacts: [contact("c1"), contact("c2")], displayMode: "modal" as const, onAddContact: vi.fn(), onClose: vi.fn(),
    onDeleteContact: vi.fn(), onUpdateContact: vi.fn(),
  };
  const draw = () => render(() => {
    const panel = ContactsPanel(props);
    return { panel, cards: elements(panel).filter(e => typeof e.type === "function" && e.type.name === "ContactCard").map(e => call(e.type, e.props)) };
  });
  // The second draw shows what the first one's effects reported.
  const view = () => { draw(); return draw(); };
  const press = (card: unknown, label: string) => elements(card).find(e => e.type === "button" && text(e.props.children).trim() === label)!;
  const close = () => call(named(view().panel, "NativeModal").props.onRequestClose);

  call(press(view().cards[0], "Edit contact").props.onClick);
  expect(press(view().cards[1], "Edit contact").props.disabled).toBe(true);
  close();
  props.contacts = [...props.contacts, contact("added")];
  expect(press(view().cards[2], "Edit contact").props.disabled).toBe(true);
  close();
  expect(props.onClose).not.toHaveBeenCalled();

  call(press(view().cards[0], "Cancel contact edit").props.onClick);
  expect(press(view().cards[1], "Edit contact").props.disabled).toBe(false);
  close();
  expect(props.onClose).toHaveBeenCalledTimes(1);
});

it("keeps the duplicate file dialog modal, and shows a failed upload inside it (#425)", async () => {
  const duplicateOf = { id: "r1", displayName: "Resume" };
  const upload = vi.fn().mockResolvedValueOnce({ saved: false, duplicateOf });
  const page = () => render(() => ResumesPage({ applications: [], getResumeFile: vi.fn(), onDeleteResume: vi.fn(), onUpdateResume: vi.fn(), onUploadResume: upload, resumes: [] }));
  const dialog = () => { const e = named(page(), "DuplicateResumeDialog"); return e && call(e.type, e.props); };
  const settle = () => new Promise(resolve => setTimeout(resolve));
  const input = elements(page()).find(e => e.type === "input" && e.props.type === "file")!;
  call(input.props.onChange, { currentTarget: { value: "" }, target: { files: [{ name: "resume.pdf" }] } }); await settle();

  const modal = () => named(dialog(), "NativeModal");
  expect(modal().props).toMatchObject({ role: "alertdialog", labelledBy: "duplicate-resume-title" });
  expect(button(dialog(), "Cancel").props["data-initial-focus"]).toBe(true);
  const uploadButton = { getClientRects: () => [{}] };
  vi.stubGlobal("document", { querySelectorAll: (selector: string) => selector === "[data-document-upload]" ? [uploadButton] : [] });
  expect(call(modal().props.fallbackFocus)).toBe(uploadButton);

  let fail!: (error: Error) => void;
  upload.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  call(button(dialog(), "Upload anyway").props.onClick);
  call(modal().props.onRequestClose); // Escape can't hide an upload that is still running.
  expect(modal()).toBeDefined();
  fail(new Error("Network error")); await settle();
  expect(text(named(dialog(), "SaveError").props.message)).toBe("Network error");

  call(modal().props.onRequestClose);
  expect(dialog()).toBeUndefined();
});
