import type { Application, Interview } from "../types/application";
import { getInterviewTypeLabel } from "./constants";
import { displayTimeZone, isValidDateTime, parseDateValue, wallTimeIn } from "./dateTime";
import { getSafeHttpUrl } from "./urls";

// One interview as a calendar event (#391). Notes are left out on purpose:
// the Google link carries everything in its URL.
export interface CalendarEvent {
  title: string;
  start: Date;
  end: Date;
  location?: string;
  description: string;
  uid: string;
}

// shortcut: fixed 60-minute length, add a duration field if users ask for it.
const EVENT_MINUTES = 60;

export function buildInterviewCalendarEvent(
  interview: Interview,
  application: Application,
): CalendarEvent | undefined {
  // Read the same way the app shows it: a time without an offset is in the
  // display time zone.
  const start = interview.dateTime && isValidDateTime(interview.dateTime)
    ? parseDateValue(interview.dateTime)
    : undefined;
  if (!start) return undefined;

  const label = interview.type === "unknown" ? undefined : getInterviewTypeLabel(interview.type);
  // "Technical interview", "Recruiter screen", "Online assessment".
  const typeLabel = !label ? "Interview"
    : /(screen|assessment|assignment|interview)$/i.test(label) ? label : `${label} interview`;
  const round = interview.round ? ` (Round ${interview.round})` : "";
  const meetingUrl = getSafeHttpUrl(interview.meetingUrl);
  const location = interview.location?.trim() || undefined;
  const jobUrl = getSafeHttpUrl(application.applicationUrl);

  return {
    title: `${application.company} – ${typeLabel}${round}`,
    start,
    end: new Date(start.getTime() + EVENT_MINUTES * 60_000),
    location: interview.mode === "onsite" ? location ?? meetingUrl : meetingUrl ?? location,
    description: [
      `Role: ${application.jobTitle}`,
      interview.platform ? `Platform: ${interview.platform}` : "",
      meetingUrl ? `Meeting link: ${meetingUrl}` : "",
      jobUrl ? `Job posting: ${jobUrl}` : "",
    ].filter(Boolean).join("\n"),
    uid: `${interview.id}@job-application-tracker`,
  };
}

// 20261203T193000Z
function utcStamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function toGoogleCalendarUrl(event: CalendarEvent) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${utcStamp(event.start)}/${utcStamp(event.end)}`,
    details: event.description,
  });
  if (event.location) params.set("location", event.location);
  return `https://calendar.google.com/calendar/render?${params}`;
}

// RFC 5545 text: escape backslash, semicolon, comma and newlines.
function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Lines over 75 octets continue on the next line after a space, without
// splitting a character.
function fold(line: string) {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward the 75.
    if (bytes + size > 75) {
      lines.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  lines.push(current);
  return lines.join("\r\n");
}

export function toIcs(event: CalendarEvent, now = new Date()) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Job Application Tracker//Interviews//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(event.start)}`,
    `DTEND:${utcStamp(event.end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    event.location ? `LOCATION:${escapeText(event.location)}` : "",
    `DESCRIPTION:${escapeText(event.description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean).map(fold).join("\r\n") + "\r\n";
}

// acme-pte-ltd-interview-2026-12-03.ics, dated as the app shows it.
export function icsFileName(event: CalendarEvent, company: string) {
  const name = company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "job";
  return `${name}-interview-${wallTimeIn(displayTimeZone(), event.start.getTime()).slice(0, 10)}.ics`;
}
