import { normalizeFollowUpDateInput } from "./followUps";

export function isValidDateTime(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.exec(value);
  return Boolean(match && normalizeFollowUpDateInput(match[1]) &&
    Number(match[2]) <= 23 && Number(match[3]) <= 59 &&
    Number(match[4] ?? 0) <= 59 && Number.isFinite(Date.parse(value)));
}

// Date-only values ("2026-11-05") are calendar days: parse them as local
// midnight rather than UTC midnight. Other values are parsed as given.
export function parseDateValue(value?: string) {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const [year, monthIndex, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(year, monthIndex, day);
  return date.getFullYear() === year && date.getMonth() === monthIndex && date.getDate() === day
    ? date : undefined;
}

export function toDateTimeLocal(value?: string) {
  if (!value || !isValidDateTime(value)) return "";
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return value.slice(0, 16);
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function dateTimeEditValue(value: string, original?: string) {
  const trimmed = value.trim();
  // Preserve original offsets, seconds and precision on a no-op edit.
  if (original && isValidDateTime(original) && trimmed === toDateTimeLocal(original)) return original;
  if (!trimmed) return undefined;
  return withLocalOffset(trimmed);
}

// A date and time typed on this device, given this device's UTC offset, so it
// stays the same moment in any time zone and keeps the clock time it was
// entered with (#401). Values with an offset, dates and invalid text are
// returned unchanged.
export function withLocalOffset<Value extends string | undefined>(value: Value): Value {
  if (!value || /(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !value.includes("T") || !isValidDateTime(value)) {
    return value;
  }
  const date = new Date(value);
  const minutes = -date.getTimezoneOffset();
  const pad = (part: number) => String(part).padStart(2, "0");
  const sign = minutes < 0 ? "-" : "+";
  // A time skipped when clocks go forward (02:30 on a spring-forward night)
  // is read by the browser as an hour later; save that reading, not the typed one.
  const read = `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const wall = read === value.slice(0, 16) ? value : read;
  return `${wall}${sign}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}` as Value;
}
