import { displayTimeZone, gmtLabel, isValidDateTime, parseDateValue, zoneOffsetMinutes } from "./dateTime";
import { normalizeFollowUpDateInput } from "./followUps";

// Date-only values are calendar days; formatting them as UTC midnight in UTC
// keeps the same day in every viewer time zone.
const calendarDateFormatter = new Intl.DateTimeFormat("en-SG", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
});

// Timestamps show in the display time zone: Settings' choice or this device's (#401).
const zoneFormatters = new Map<string, { date: Intl.DateTimeFormat; dateTime: Intl.DateTimeFormat }>();

function displayFormatters() {
  const zone = displayTimeZone();
  let formatters = zoneFormatters.get(zone);
  if (!formatters) {
    formatters = {
      date: new Intl.DateTimeFormat("en-SG", { day: "2-digit", month: "short", timeZone: zone, year: "numeric" }),
      dateTime: new Intl.DateTimeFormat("en-SG", { day: "2-digit", hour: "2-digit", minute: "2-digit", month: "short", timeZone: zone, year: "numeric" }),
    };
    zoneFormatters.set(zone, formatters);
  }
  return formatters;
}

export function formatDate(value?: string) {
  if (!value) {
    return "";
  }

  const day = normalizeFollowUpDateInput(value.split("T")[0]);

  if (!day) {
    return "Invalid date";
  }

  if (!value.includes("T")) {
    return calendarDateFormatter.format(new Date(`${day}T00:00:00Z`));
  }

  return isValidDateTime(value) ? displayFormatters().date.format(parseDateValue(value)) : "Invalid date";
}

export function formatDateRange(start?: string, end?: string) {
  return [formatDate(start), formatDate(end)].filter(Boolean).join(" - ");
}

export function formatDeadline(value?: string) {
  if (!value) {
    return "";
  }

  return value.includes("T")
    ? formatSafeDateTime(value)
    : formatDate(value);
}

export function formatDateTime(value?: string) {
  if (!value) {
    return "Not scheduled";
  }

  return formatSafeDateTime(value);
}

export function formatUpdatedAt(value: string) {
  return formatSafeDateTime(value);
}

// Shows a time in the display time zone. A time entered in another zone also
// shows its own clock time: "10 Dec 2026, 01:00 pm (02:00 pm GMT+8)" (#401).
function formatSafeDateTime(value: string) {
  if (!isValidDateTime(value)) return "Invalid date";
  const date = parseDateValue(value)!;
  const { date: dateFormatter, dateTime: dateTimeFormatter } = displayFormatters();
  const shown = dateTimeFormatter.format(date);
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(value);
  if (!offset) return shown;
  const minutes = (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]));
  if (minutes === zoneOffsetMinutes(displayTimeZone(), date.getTime())) return shown;
  // The entered clock time, read as UTC so no zone shifts it again.
  const entered = new Date(date.getTime() + minutes * 60_000);
  const sameDay = dateFormatter.format(date) === calendarDateFormatter.format(entered);
  return `${shown} (${(sameDay ? utcTimeFormatter : utcDateTimeFormatter).format(entered)} ${gmtLabel(minutes)})`;
}

const utcTimeFormatter = new Intl.DateTimeFormat("en-SG", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const utcDateTimeFormatter = new Intl.DateTimeFormat("en-SG", { day: "2-digit", hour: "2-digit", minute: "2-digit", month: "short", timeZone: "UTC", year: "numeric" });
