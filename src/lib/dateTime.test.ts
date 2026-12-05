import { afterEach, describe, expect, it, vi } from "vitest";
import { dateTimeEditValue, isValidDateTime, parseDateValue, setDisplayTimeZone, toDateTimeLocal, withLocalOffset, zonedDateTime } from "./dateTime";

afterEach(() => vi.unstubAllEnvs());
describe("datetime edit boundaries", () => {
  it.each(["2026-99-99T99:99", "2026-02-29T12:00", "2026-04-31T12:00", "2026-10-30T24:00", "2026-10-30T12:60", "2026-10-30T12:00junk"])("rejects %s", value => {
    expect(isValidDateTime(value)).toBe(false);
  });
  it.each(["2028-02-29T12:00", "2026-10-30T12:00:30.123Z", "2026-10-30T12:00+08:00"])("accepts %s", value => {
    expect(isValidDateTime(value)).toBe(true);
  });
  it.each(["UTC", "Asia/Singapore", "America/New_York"])("preserves no-op instants and precision in %s", zone => {
    vi.stubEnv("TZ", zone);
    for (const value of ["2026-10-30T04:00:30.123Z", "2026-10-30T12:00:30+08:00"]) {
      expect(dateTimeEditValue(toDateTimeLocal(value), value)).toBe(value);
    }
  });
  it("saves a changed time with this device's offset and allows clearing (#401)", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    expect(toDateTimeLocal("2026-10-30T04:00:00Z")).toBe("2026-10-30T12:00");
    expect(dateTimeEditValue("2026-10-30T13:00", "2026-10-30T04:00:00Z")).toBe("2026-10-30T13:00+08:00");
    expect(dateTimeEditValue("2026-10-30T13:00", "2026-10-30T12:00")).toBe("2026-10-30T13:00+08:00");
    expect(dateTimeEditValue("", "2026-10-30T04:00:00Z")).toBeUndefined();
    expect(dateTimeEditValue("", "invalid")).toBeUndefined();
    expect(toDateTimeLocal("invalid")).toBe("");
  });
});

describe("withLocalOffset (#401)", () => {
  it.each([
    ["Asia/Singapore", "2026-12-10T14:00", "2026-12-10T14:00+08:00"],
    ["Asia/Ho_Chi_Minh", "2026-12-10T14:00", "2026-12-10T14:00+07:00"],
    ["Asia/Kolkata", "2026-12-10T14:00", "2026-12-10T14:00+05:30"],
    ["America/New_York", "2026-01-10T14:00", "2026-01-10T14:00-05:00"],
    ["America/New_York", "2026-07-10T14:00", "2026-07-10T14:00-04:00"],
    // 02:30 doesn't exist on 8 March 2026 in New York; the browser reads it as 03:30.
    ["America/New_York", "2026-03-08T02:30", "2026-03-08T03:30-04:00"],
    // A mistyped early year stays as typed, so the user can see and fix it.
    ["UTC", "0202-01-01T10:00", "0202-01-01T10:00+00:00"],
  ])("adds the offset %s uses on %s", (zone, value, expected) => {
    vi.stubEnv("TZ", zone);
    expect(withLocalOffset(value)).toBe(expected);
    expect(new Date(withLocalOffset(value)).getTime()).toBe(new Date(value).getTime());
  });

  it("leaves zoned times, dates, empty and invalid values unchanged", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    for (const value of ["2026-12-10T14:00+07:00", "2026-12-10T06:00:00.000Z", "2026-12-10", "", "2026-02-30T10:00", undefined]) {
      expect(withLocalOffset(value)).toBe(value);
    }
  });
});

describe("zonedDateTime (#401)", () => {
  it.each([
    ["2026-12-10T10:00", "Europe/London", "2026-12-10T10:00+00:00"],
    ["2026-07-10T10:00", "Europe/London", "2026-07-10T10:00+01:00"],
    ["2026-12-10T10:00", "Asia/Kolkata", "2026-12-10T10:00+05:30"],
    ["2026-11-01T01:30", "America/New_York", "2026-11-01T01:30-04:00"],
    ["2026-03-08T02:30", "America/New_York", "2026-03-08T03:30-04:00"],
  ])("reads %s in %s, whatever this device's zone", (wall, zone, expected) => {
    vi.stubEnv("TZ", "Asia/Singapore");
    expect(zonedDateTime(wall, zone)).toBe(expected);
  });
});

describe("time zone chosen in Settings (#401)", () => {
  afterEach(() => setDisplayTimeZone(""));

  it("types, shows and reads times in the chosen zone instead of this device's", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    setDisplayTimeZone("Asia/Ho_Chi_Minh");
    expect(withLocalOffset("2026-12-10T13:00")).toBe("2026-12-10T13:00+07:00");
    expect(toDateTimeLocal("2026-12-10T14:00+08:00")).toBe("2026-12-10T13:00");
    expect(parseDateValue("2026-12-10T13:00")?.toISOString()).toBe("2026-12-10T06:00:00.000Z");
    expect(dateTimeEditValue("2026-12-10T13:00", "2026-12-10T14:00+08:00")).toBe("2026-12-10T14:00+08:00");
  });

  it("follows this device again for Automatic or an unknown zone", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    for (const zone of ["", "Not/AZone"]) {
      setDisplayTimeZone(zone);
      expect(withLocalOffset("2026-12-10T14:00")).toBe("2026-12-10T14:00+08:00");
    }
  });
});
