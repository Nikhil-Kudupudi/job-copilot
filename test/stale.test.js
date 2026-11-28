import { describe, expect, test } from "vitest";
import { STALE_DAYS, findStale } from "../src/stale.js";

const NOW = new Date("2026-11-27T12:00:00Z");

/** A row whose chosen timestamp sits `days` before NOW. */
const row = (overrides, days = 0, field = "statusUpdatedAt") => ({
  id: "r1",
  status: "Applied",
  [field]: new Date(NOW.getTime() - days * 86400000).toISOString(),
  ...overrides
});

describe("STALE_DAYS", () => {
  test("is 30", () => {
    expect(STALE_DAYS).toBe(30);
  });
});

describe("findStale", () => {
  test("flips an Applied row idle for 31 days", () => {
    expect(findStale([row({}, 31)], NOW)).toEqual([
      { id: "r1", from: "Applied", to: "No Reply" }
    ]);
  });

  test("leaves a row idle for 29 days alone", () => {
    expect(findStale([row({}, 29)], NOW)).toEqual([]);
  });

  test("leaves a row idle for exactly 30 days alone -- the rule is MORE than 30", () => {
    expect(findStale([row({}, 30)], NOW)).toEqual([]);
  });

  test("flips an In Progress row idle for 45 days", () => {
    expect(findStale([row({ status: "In Progress" }, 45)], NOW)).toEqual([
      { id: "r1", from: "In Progress", to: "No Reply" }
    ]);
  });

  test("reads a legacy Interview row forward and flips it", () => {
    expect(findStale([row({ status: "Interview" }, 60)], NOW)).toEqual([
      { id: "r1", from: "In Progress", to: "No Reply" }
    ]);
  });

  test.each(["Rejected", "Accepted", "No Reply"])(
    "never touches %s, however old",
    (status) => {
      expect(findStale([row({ status }, 400)], NOW)).toEqual([]);
    }
  );

  test("prefers statusUpdatedAt over an ancient appliedDate", () => {
    const r = {
      id: "r1",
      status: "Applied",
      statusUpdatedAt: new Date(NOW.getTime() - 2 * 86400000).toISOString(),
      appliedDate: "2020-01-01T00:00:00Z"
    };
    expect(findStale([r], NOW)).toEqual([]);
  });

  test("falls back to appliedDate when statusUpdatedAt is absent", () => {
    expect(findStale([row({}, 90, "appliedDate")], NOW)).toEqual([
      { id: "r1", from: "Applied", to: "No Reply" }
    ]);
  });

  test("never flips an undated row -- that is missing data, not an old application", () => {
    expect(findStale([{ id: "r1", status: "Applied" }], NOW)).toEqual([]);
  });

  test("treats an unparseable date as a missing one", () => {
    expect(findStale([{ id: "r1", status: "Applied", statusUpdatedAt: "not a date" }], NOW))
      .toEqual([]);
  });

  test.each([
    ["blank", ""],
    ["null", null],
    ["unrecognised", "Ghosted"]
  ])("never flips a %s status, however old", (_label, status) => {
    expect(findStale([row({ status }, 400)], NOW)).toEqual([]);
  });

  test("returns [] for no rows", () => {
    expect(findStale([], NOW)).toEqual([]);
  });

  test("is pure: same arguments, same answer, and rows are not mutated", () => {
    const rows = [row({}, 40), row({ id: "r2", status: "Rejected" }, 400)];
    const before = JSON.stringify(rows);
    const first = findStale(rows, NOW);
    const second = findStale(rows, NOW);
    expect(second).toEqual(first);
    expect(JSON.stringify(rows)).toBe(before);
  });
});
