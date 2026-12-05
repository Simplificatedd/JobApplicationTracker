import { isValidDateTime } from "./dateTime";
import { normalizeFollowUpDateInput } from "./followUps";

const dateFormatter = new Intl.DateTimeFormat("en-SG", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

// Date-only values are calendar days; formatting them as UTC midnight in UTC
// keeps the same day in every viewer time zone.
const calendarDateFormatter = new Intl.DateTimeFormat("en-SG", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-SG", {
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  year: "numeric",
});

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

  return isValidDateTime(value) ? dateFormatter.format(new Date(value)) : "Invalid date";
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

// Shows a time in this device's zone. A time entered in another zone also
// shows its own clock time: "10 Dec 2026, 01:00 pm (02:00 pm GMT+8)" (#401).
function formatSafeDateTime(value: string) {
  if (!isValidDateTime(value)) return "Invalid date";
  const date = new Date(value);
  const shown = dateTimeFormatter.format(date);
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(value);
  if (!offset) return shown;
  const minutes = (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]));
  if (minutes === -date.getTimezoneOffset()) return shown;
  // The entered clock time, read as UTC so no zone shifts it again.
  const entered = new Date(date.getTime() + minutes * 60_000);
  const sameDay = dateFormatter.format(date) === calendarDateFormatter.format(entered);
  const zone = `GMT${offset[1]}${Number(offset[2])}${offset[3] === "00" ? "" : `:${offset[3]}`}`;
  return `${shown} (${(sameDay ? utcTimeFormatter : utcDateTimeFormatter).format(entered)} ${zone})`;
}

const utcTimeFormatter = new Intl.DateTimeFormat("en-SG", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const utcDateTimeFormatter = new Intl.DateTimeFormat("en-SG", { day: "2-digit", hour: "2-digit", minute: "2-digit", month: "short", timeZone: "UTC", year: "numeric" });
