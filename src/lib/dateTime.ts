import { normalizeFollowUpDateInput } from "./followUps";

export function isValidDateTime(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.exec(value);
  return Boolean(match && normalizeFollowUpDateInput(match[1]) &&
    Number(match[2]) <= 23 && Number(match[3]) <= 59 &&
    Number(match[4] ?? 0) <= 59 && Number.isFinite(Date.parse(value)));
}

// Dates before this year are typing mistakes, such as 1026 for 2026 (#410).
export const EARLIEST_YEAR = 2000;

const TYPED_DATE_FIELDS = [
  "dateApplied", "roleStartDate", "roleEndDate", "followUpDate", "offerDeadline",
  "dateTime", "deadline", "deadlineReceivedAt",
  "receivedAt", "scheduledStart", "submittedAt",
];

// Only changed dates are checked, so an old saved mistake never blocks other edits.
export function mistypedYearError(changes: object, saved: object = {}) {
  const before = saved as Record<string, unknown>;
  for (const [field, value] of Object.entries(changes)) {
    if (!TYPED_DATE_FIELDS.includes(field) || typeof value !== "string" || value === before[field]) continue;
    const year = /^(\d{4})-/.exec(value)?.[1];
    if (year && Number(year) < EARLIEST_YEAR) {
      return `The year ${year} looks like a mistake. Enter a date from ${EARLIEST_YEAR} onwards.`;
    }
  }
  return undefined;
}

// Date-only values ("2026-11-05") are calendar days: parse them as local
// midnight rather than UTC midnight. Other values are parsed as given.
export function parseDateValue(value?: string) {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    // A date and time without an offset is a wall time in the display zone.
    const date = new Date(isValidDateTime(value) ? withLocalOffset(value) : value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const [year, monthIndex, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(year, monthIndex, day);
  return date.getFullYear() === year && date.getMonth() === monthIndex && date.getDate() === day
    ? date : undefined;
}

// The wall clock time of an absolute value in the display time zone, for a
// datetime-local input. A value without an offset is already a wall time.
export function toDateTimeLocal(value?: string) {
  if (!value || !isValidDateTime(value)) return "";
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return value.slice(0, 16);
  return wallTimeIn(displayTimeZone(), new Date(value).getTime());
}

// toDateTimeLocal for a form draft: unreadable text is kept as saved, so the
// user can see and fix it.
export function toDateTimeDraft(value?: string) {
  return value ? toDateTimeLocal(value) || value.slice(0, 16) : "";
}

export function dateTimeEditValue(value: string, original?: string) {
  const trimmed = value.trim();
  // Preserve original offsets, seconds and precision on a no-op edit.
  if (original && isValidDateTime(original) && trimmed === toDateTimeLocal(original)) return original;
  if (!trimmed) return undefined;
  return withLocalOffset(trimmed);
}

// A date and time typed in the display time zone, saved with that zone's UTC
// offset, so it stays the same moment in any time zone and keeps the clock
// time it was entered with (#401). Values with an offset, dates and invalid
// text are returned unchanged.
export function withLocalOffset<Value extends string | undefined>(value: Value): Value {
  if (!value || /(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !value.includes("T") || !isValidDateTime(value)) {
    return value;
  }
  return zonedDateTime(value, displayTimeZone()) as Value;
}

// The time zone times are shown and typed in: the one chosen in Settings, or
// this device's (#401). Set from Settings when they load or change.
let chosenTimeZone = "";

export function setDisplayTimeZone(zone: string) {
  chosenTimeZone = isTimeZone(zone) ? zone : "";
}

export function deviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function displayTimeZone() {
  return chosenTimeZone || deviceTimeZone();
}

export function isTimeZone(zone: string) {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const partFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneParts(zone: string, ms: number) {
  let formatter = partFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    partFormatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

// Milliseconds of a wall clock time read as if it were UTC.
function wallAsUtc({ year, month, day, hour, minute, second = 0 }: { year: number; month: number; day: number; hour: number; minute: number; second?: number }) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day); // setUTCFullYear keeps years below 100
  date.setUTCHours(hour, minute, second);
  return date.getTime();
}

// The zone's UTC offset at a moment, in whole minutes east of UTC.
export function zoneOffsetMinutes(zone: string, ms: number) {
  return Math.round((wallAsUtc(zoneParts(zone, ms)) - Math.floor(ms / 1000) * 1000) / 60_000);
}

export function wallTimeIn(zone: string, ms: number) {
  const { year, month, day, hour, minute } = zoneParts(zone, ms);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

export function formatOffset(minutes: number) {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
}

// A wall clock time in `zone` as that time plus the zone's offset, e.g.
// zonedDateTime("2026-12-10T10:00", "Europe/London") = "2026-12-10T10:00+00:00".
// A time skipped when clocks go forward is moved an hour later, as browsers do.
export function zonedDateTime(wall: string, zone: string) {
  const [, year, month, day, hour, minute] = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wall)!.map(Number);
  const asUtc = wallAsUtc({ year, month, day, hour, minute });
  const firstGuess = asUtc - zoneOffsetMinutes(zone, asUtc) * 60_000;
  const secondGuess = asUtc - zoneOffsetMinutes(zone, firstGuess) * 60_000;
  // In a skipped hour neither guess reads back as the wall time; the first is
  // the later moment.
  const ms = wallTimeIn(zone, secondGuess) === wall.slice(0, 16) ? secondGuess : firstGuess;
  const read = wallTimeIn(zone, ms);
  return `${read === wall.slice(0, 16) ? wall : read}${formatOffset(zoneOffsetMinutes(zone, ms))}`;
}

// "GMT+8", "GMT-5", "GMT+5:30", "GMT+0".
export function gmtLabel(minutes: number) {
  const remainder = Math.abs(minutes) % 60;
  return `GMT${minutes < 0 ? "-" : "+"}${Math.floor(Math.abs(minutes) / 60)}${remainder ? `:${String(remainder).padStart(2, "0")}` : ""}`;
}

// "Asia/Ho_Chi_Minh" -> "Ho Chi Minh".
export function timeZoneCity(zone: string) {
  return zone.split("/").pop()!.replace(/_/g, " ");
}
