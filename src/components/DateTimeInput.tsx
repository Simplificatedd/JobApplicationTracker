import { useState } from "react";
import { displayTimeZone, timeZoneCity, wallTimeIn, zonedDateTime } from "../lib/dateTime";
import { TimeZoneSelect } from "./TimeZoneSelect";

// A datetime-local input typed in the display time zone, with a folded-away
// option to type it in another zone ("10 am London time") (#401). In another
// zone the value carries that zone's offset; otherwise it is the plain wall
// time, which saving gives the display zone's offset.
export function DateTimeInput({
  className = "field-control",
  id,
  onChange,
  value,
}: {
  className?: string;
  id?: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const [zone, setZone] = useState(displayTimeZone);
  const [isPicking, setIsPicking] = useState(false);
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value));
  const wall = hasOffset ? wallTimeIn(zone, Date.parse(value)) : value.slice(0, 16);

  function emit(nextWall: string, nextZone: string) {
    onChange(!nextWall || nextZone === displayTimeZone() ? nextWall : zonedDateTime(nextWall, nextZone));
  }

  return (
    <span className="block min-w-0 flex-1">
      <input
        className={className}
        id={id}
        onChange={(event) => emit(event.target.value, zone)}
        type="datetime-local"
        value={wall}
      />
      <span className="mt-1 flex items-center gap-1 text-xs text-muted">
        {timeZoneCity(zone)} time ·
        <button
          aria-expanded={isPicking}
          className="touch-target font-semibold text-primary hover:underline"
          onClick={() => setIsPicking((open) => !open)}
          type="button"
        >
          Change<span className="sr-only"> time zone</span>
        </button>
      </span>
      {isPicking ? (
        <TimeZoneSelect
          className="field-control mt-1"
          label="Time zone for this time"
          onChange={(next) => {
            setZone(next);
            emit(wall, next);
          }}
          value={zone}
        />
      ) : null}
    </span>
  );
}
