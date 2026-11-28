import { describe, expect, test } from "vitest";
import { differenceInCalendarDays, parseISO } from "date-fns";

/**
 * Proves two things at once: the runner is wired, and `date-fns` resolves.
 * Every later task leans on both.
 */
describe("harness", () => {
  test("date-fns measures a known two-day gap", () => {
    const gap = differenceInCalendarDays(
      parseISO("2026-03-03T00:00:00Z"),
      parseISO("2026-03-01T00:00:00Z")
    );
    expect(gap).toBe(2);
  });
});
