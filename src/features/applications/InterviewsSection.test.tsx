import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { application } from "../../test/assessmentFixtures";
import type { Interview } from "../../types/application";
import { InterviewsSection } from "./InterviewsSection";

const interview: Interview = {
  id: "int-1",
  applicationId: application.id,
  dateTime: "2026-12-03T14:30:00+08:00",
  round: 2,
  type: "technical-interview",
  mode: "video",
  proctored: false,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

function render(interviews: Interview[], archivedAt?: string) {
  return renderToStaticMarkup(
    <InterviewsSection
      application={{ ...application, archivedAt }}
      interviews={interviews}
      onAdd={vi.fn()}
      onConvert={vi.fn()}
      onDelete={vi.fn()}
      onUpdate={vi.fn()}
    />,
  );
}

describe("add an interview to a calendar (#391)", () => {
  it("offers Google Calendar in a new tab and an .ics download for a scheduled interview", () => {
    const markup = render([interview]);
    const google = /<a[^>]*aria-label="Add Round 2 interview to Google Calendar"[^>]*>/.exec(markup)?.[0];
    expect(google).toContain('href="https://calendar.google.com/calendar/render?action=TEMPLATE');
    expect(google).toContain('target="_blank"');
    expect(google).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('aria-label="Download Round 2 interview as a calendar file"');
  });

  it("still offers it on an archived job", () => {
    expect(render([interview], "2026-11-20T00:00:00.000Z")).toContain("Google Calendar");
  });

  it("hides it when the interview has no time", () => {
    const markup = render([{ ...interview, dateTime: undefined }]);
    expect(markup).not.toContain("Google Calendar");
    expect(markup).not.toContain("Download .ics");
  });
});
