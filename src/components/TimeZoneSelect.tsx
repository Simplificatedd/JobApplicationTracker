import { gmtLabel, timeZoneCity, zoneOffsetMinutes } from "../lib/dateTime";

// Shown first; the rest follow A–Z. A native select opens as a scrolling
// wheel on phones (#401).
const COMMON_TIME_ZONES = [
  "Asia/Singapore", "Asia/Ho_Chi_Minh", "Asia/Kuala_Lumpur", "Asia/Jakarta",
  "Asia/Bangkok", "Asia/Manila", "Asia/Hong_Kong", "Asia/Tokyo",
  "Australia/Sydney", "Europe/London", "America/New_York", "America/Los_Angeles",
];

function allTimeZones() {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  return supported ? supported("timeZone") : COMMON_TIME_ZONES;
}

function zoneLabel(zone: string, now: number) {
  return `${timeZoneCity(zone)} (${gmtLabel(zoneOffsetMinutes(zone, now))})`;
}

// Built once on first use: about 400 zones, labelled with today's offsets.
let zoneOptions: { common: ZoneOption[]; rest: ZoneOption[] } | undefined;
type ZoneOption = { zone: string; label: string };

function getZoneOptions() {
  if (!zoneOptions) {
    const now = Date.now();
    const toOption = (zone: string) => ({ zone, label: zoneLabel(zone, now) });
    zoneOptions = {
      common: COMMON_TIME_ZONES.map(toOption),
      rest: allTimeZones()
        .filter((zone) => !COMMON_TIME_ZONES.includes(zone))
        .map(toOption)
        .sort((left, right) => left.label.localeCompare(right.label)),
    };
  }
  return zoneOptions;
}

export function TimeZoneSelect({
  automaticLabel,
  className = "field-control",
  id,
  label,
  onChange,
  value,
}: {
  // When set, adds a first option with value "" (follow this device).
  automaticLabel?: string;
  className?: string;
  id?: string;
  label?: string;
  onChange: (zone: string) => void;
  value: string;
}) {
  const options = getZoneOptions();
  // A saved zone missing from the list (an alias such as Asia/Saigon) still shows.
  const missing = value && ![...options.common, ...options.rest].some(({ zone }) => zone === value);

  return (
    <select aria-label={label} className={className} id={id} onChange={(event) => onChange(event.target.value)} value={value}>
      {automaticLabel ? <option value="">{automaticLabel}</option> : null}
      {missing ? <option value={value}>{timeZoneCity(value)}</option> : null}
      <optgroup label="Common">
        {options.common.map(({ zone, label: text }) => <option key={zone} value={zone}>{text}</option>)}
      </optgroup>
      <optgroup label="All time zones">
        {options.rest.map(({ zone, label: text }) => <option key={zone} value={zone}>{text}</option>)}
      </optgroup>
    </select>
  );
}
