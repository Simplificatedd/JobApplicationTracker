import { afterEach, describe, expect, it, vi } from "vitest";
import { application, interview, snapshot } from "../test/assessmentFixtures";
import { normalizeSnapshot } from "./normalizeSnapshot";

afterEach(() => vi.unstubAllEnvs());

describe("normalizeSnapshot time zones (#401)", () => {
  it("gives times saved without a zone this device's offset, once, and leaves dates and zoned times alone", () => {
    vi.stubEnv("TZ", "Asia/Singapore");
    const saved = snapshot({
      applications: [{ ...application, followUpDate: "2026-12-12", offerDeadline: "2026-12-20T17:00" }],
      interviews: [
        { ...interview(1), dateTime: "2026-12-10T14:00", deadline: "2026-12-09T10:00:00.000Z" },
        { ...interview(2), dateTime: "2026-12-11T09:00+07:00" },
      ],
    });

    const normalized = normalizeSnapshot(saved);

    expect(normalized.applications[0]).toMatchObject({ followUpDate: "2026-12-12", offerDeadline: "2026-12-20T17:00+08:00" });
    expect(normalized.interviews.map(({ dateTime, deadline }) => [dateTime, deadline])).toEqual([
      ["2026-12-10T14:00+08:00", "2026-12-09T10:00:00.000Z"],
      ["2026-12-11T09:00+07:00", undefined],
    ]);
    vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
    expect(normalizeSnapshot(normalized)).toEqual(normalized);
  });
});
