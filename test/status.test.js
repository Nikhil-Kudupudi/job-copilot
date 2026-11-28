import { describe, expect, test } from "vitest";
import {
  OPEN,
  STATUSES,
  TERMINAL,
  isKnownStatus,
  isValidStatus,
  normaliseStatus
} from "../public/status.js";

describe("STATUSES", () => {
  test("is the five-status pipeline in reading order", () => {
    expect(STATUSES).toEqual([
      "Applied",
      "In Progress",
      "Rejected",
      "Accepted",
      "No Reply"
    ]);
  });

  test("TERMINAL and OPEN are disjoint and leave No Reply in neither", () => {
    const overlap = [...TERMINAL].filter((s) => OPEN.has(s));
    expect(overlap).toEqual([]);
    expect(TERMINAL.size + OPEN.size).toBe(4);
    expect(TERMINAL.has("No Reply")).toBe(false);
    expect(OPEN.has("No Reply")).toBe(false);
  });
});

/**
 * One table, three predicates, because the interesting part is where they
 * disagree: `Interview` is known but not valid, `Ghosted` is neither, and
 * both normalise to something.
 */
const CASES = [
  { input: "Applied", normalised: "Applied", valid: true, known: true },
  { input: "  rejected ", normalised: "Rejected", valid: false, known: true },
  { input: "Interview", normalised: "In Progress", valid: false, known: true },
  { input: "Offer", normalised: "Accepted", valid: false, known: true },
  { input: "No Reply", normalised: "No Reply", valid: true, known: true },
  { input: "", normalised: "Applied", valid: false, known: false },
  { input: null, normalised: "Applied", valid: false, known: false },
  { input: undefined, normalised: "Applied", valid: false, known: false },
  { input: "Ghosted", normalised: "Applied", valid: false, known: false }
];

describe.each(CASES)("$input", ({ input, normalised, valid, known }) => {
  test(`normalises to ${normalised}`, () => {
    expect(normaliseStatus(input)).toBe(normalised);
  });

  test(`isValidStatus is ${valid}`, () => {
    expect(isValidStatus(input)).toBe(valid);
  });

  test(`isKnownStatus is ${known}`, () => {
    expect(isKnownStatus(input)).toBe(known);
  });
});

describe("isValidStatus", () => {
  test("is strict about case, so the API rejects what it cannot echo back", () => {
    expect(isValidStatus("In Progress")).toBe(true);
    expect(isValidStatus("in progress")).toBe(false);
  });
});
