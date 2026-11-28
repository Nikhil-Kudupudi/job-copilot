import { describe, expect, test } from "vitest";
import { kpiCounts, statusCounts, statusOf } from "../public/metrics.js";

const row = (status) => ({ id: Math.random().toString(36), status });

describe("statusOf", () => {
  test.each([
    ["Applied", "Applied"],
    ["In Progress", "In Progress"],
    ["Interview", "In Progress"],
    ["Offer", "Accepted"],
    ["  no reply ", "No Reply"],
    ["", "Applied"],
    [undefined, "Applied"]
  ])("reads %p as %s", (input, expected) => {
    expect(statusOf({ status: input })).toBe(expected);
  });

  test("has no Other bucket -- every row lands on one of the five", () => {
    expect(statusOf({ status: "Ghosted" })).toBe("Applied");
  });
});

/**
 * The real sheet as of writing: 23 rows, 2 Applied, 9 Rejected, 12 No Reply.
 * These are the numbers on the dashboard, so they are the numbers to assert.
 */
const REAL_SHEET = [
  ...Array(2).fill(null).map(() => row("Applied")),
  ...Array(9).fill(null).map(() => row("Rejected")),
  ...Array(12).fill(null).map(() => row("No Reply"))
];

describe("kpiCounts", () => {
  test("counts the real sheet the way the tiles must read", () => {
    expect(kpiCounts(REAL_SHEET)).toEqual({
      total: 23,
      open: 2,
      closed: 21,
      answered: 0
    });
  });

  test("No Reply is closed out, not still open", () => {
    const { open, closed } = kpiCounts([row("Applied"), row("No Reply")]);
    expect(open).toBe(1);
    expect(closed).toBe(1);
  });

  test("open is Applied plus In Progress", () => {
    expect(kpiCounts([row("Applied"), row("In Progress"), row("Rejected")]).open).toBe(2);
  });

  test("answered is In Progress plus Accepted -- someone replied", () => {
    const rows = [row("Applied"), row("In Progress"), row("Accepted"), row("Rejected"), row("No Reply")];
    expect(kpiCounts(rows).answered).toBe(2);
  });

  test("legacy rows count under their modern status", () => {
    expect(kpiCounts([row("Interview"), row("Offer")])).toEqual({
      total: 2,
      open: 1,
      closed: 1,
      answered: 2
    });
  });

  test("open and closed always sum to total", () => {
    const { total, open, closed } = kpiCounts(REAL_SHEET);
    expect(open + closed).toBe(total);
  });

  test("handles an empty sheet without dividing by zero", () => {
    expect(kpiCounts([])).toEqual({ total: 0, open: 0, closed: 0, answered: 0 });
  });
});

describe("statusCounts", () => {
  test("tallies by the normalised status", () => {
    expect(statusCounts([row("Applied"), row("Interview"), row("Interview")])).toEqual({
      Applied: 1,
      "In Progress": 2
    });
  });
});
