import { afterEach, describe, expect, it, vi } from "vitest";
import type { Application, Interview } from "../types/application";
import { buildInterviewCalendarEvent, icsFileName, toGoogleCalendarUrl, toIcs } from "./calendar";

const application = {
  id: "app-1",
  company: "Acme",
  jobTitle: "Software Engineer",
  applicationUrl: "https://jobs.example.com/123",
} as Application;

function interview(overrides: Partial<Interview> = {}): Interview {
  return {
    id: "int-1",
    applicationId: "app-1",
    dateTime: "2026-12-03T14:30:00+01:00",
    type: "technical-interview",
    mode: "video",
    proctored: false,
    meetingUrl: "https://meet.example.com/abc",
    notes: "SECRET NOTES",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

const event = (overrides: Partial<Interview> = {}, app = application) =>
  buildInterviewCalendarEvent(interview(overrides), app)!;

const unfold = (ics: string) => ics.replace(/\r\n /g, "");

afterEach(() => vi.unstubAllEnvs());

describe("buildInterviewCalendarEvent (#391)", () => {
  it("returns undefined without a valid time", () => {
    for (const dateTime of [undefined, "", "not a date", "2026-02-31T10:00"]) {
      expect(buildInterviewCalendarEvent(interview({ dateTime }), application)).toBeUndefined();
    }
  });

  it("reads a time without an offset in the display zone, and an absolute time as given", () => {
    vi.stubEnv("TZ", "America/New_York");
    const local = toIcs(event({ dateTime: "2026-12-03T14:30" }));
    expect(local).toContain("DTSTART:20261203T193000Z\r\n");
    expect(local).toContain("DTEND:20261203T203000Z\r\n");
    expect(toIcs(event())).toContain("DTSTART:20261203T133000Z\r\n");
  });

  it("ends an hour later across the end of a year", () => {
    expect(toIcs(event({ dateTime: "2026-12-31T23:30:00Z" }))).toContain("DTEND:20270101T003000Z\r\n");
  });

  it("titles with the readable type, and the round only when set", () => {
    expect(event().title).toBe("Acme – Technical interview");
    expect(event({ round: 2, type: "recruiter-screen" }).title).toBe("Acme – Recruiter screen (Round 2)");
    expect(event({ type: "unknown" }).title).toBe("Acme – Interview");
  });

  it("uses the meeting link for remote interviews, the address in person, and drops unsafe links", () => {
    expect(event({ location: "Level 5" }).location).toBe("https://meet.example.com/abc");
    expect(event({ mode: "onsite", location: "1 Raffles Place" }).location).toBe("1 Raffles Place");
    const unsafe = event({ meetingUrl: "javascript:alert(1)" }, { ...application, applicationUrl: "javascript:alert(2)" });
    expect(unsafe.location).toBeUndefined();
    expect(unsafe.description).toBe("Role: Software Engineer");
  });

  it("never exports notes", () => {
    expect(toGoogleCalendarUrl(event())).not.toContain("SECRET");
    expect(toIcs(event())).not.toContain("SECRET");
  });
});

describe("toGoogleCalendarUrl (#391)", () => {
  it("prefills a template event in UTC and encodes special characters", () => {
    const tricky = event({}, { ...application, company: "A&B #1 🚀" });
    const url = new URL(toGoogleCalendarUrl(tricky));
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("dates")).toBe("20261203T133000Z/20261203T143000Z");
    expect(url.searchParams.get("text")).toBe("A&B #1 🚀 – Technical interview");
    expect(url.searchParams.get("details")).toBe(tricky.description);
    expect(tricky.description).toContain("\n");
  });
});

describe("toIcs (#391)", () => {
  it("writes one event with CRLF line endings and a stable UID", () => {
    const ics = toIcs(event(), new Date("2026-11-30T08:00:00Z"));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("UID:int-1@job-application-tracker\r\n");
    expect(ics).toContain("DTSTAMP:20261130T080000Z\r\n");
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("escapes text", () => {
    const ics = unfold(toIcs(event({}, { ...application, company: "Smith, Jones; Co\\Ltd" })));
    expect(ics).toContain("SUMMARY:Smith\\, Jones\\; Co\\\\Ltd – Technical interview\r\n");
    expect(ics).toContain("DESCRIPTION:Role: Software Engineer\\nMeeting link: https://meet.example.com/abc\\n");
  });

  it("folds lines at 75 octets without splitting characters", () => {
    const longUrl = `https://meet.example.com/${"x".repeat(150)}`;
    const company = "東京株式会社".repeat(8);
    const ics = toIcs(event({ meetingUrl: longUrl }, { ...application, company }));
    const encoder = new TextEncoder();
    for (const line of ics.split("\r\n")) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(ics)).toContain(`LOCATION:${longUrl}\r\n`);
    expect(unfold(ics)).toContain(`SUMMARY:${company} – Technical interview\r\n`);
  });
});

describe("icsFileName (#391)", () => {
  it("names the file after the company and the shown date", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    expect(icsFileName(event({ dateTime: "2026-12-03T23:30:00Z" }), "Acme Pte. Ltd.")).toBe("acme-pte-ltd-interview-2026-12-04.ics");
  });
});
