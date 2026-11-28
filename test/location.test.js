import { describe, expect, test } from "vitest";
import { resumeLocation } from "../public/location.js";

const HOME = "Boston, MA";
const at = (jobLocation) => resumeLocation(HOME, jobLocation);

describe("resumeLocation -- the posting is in the home state", () => {
  test.each([
    "Boston, MA",
    "Cambridge, MA",
    "Somerville-MA",
    "Massachusetts",
    "Boston, MA (Hybrid)",
    "Wakefield, MA 01880",
    "Boston"
  ])("prints the home city for %p", (jd) => {
    expect(at(jd)).toBe(HOME);
  });
});

describe("resumeLocation -- remote roles", () => {
  test.each(["Remote", "Remote - US", "US Remote", "Work from home"])(
    "prints the home city for %p, since being local costs nothing",
    (jd) => {
      expect(at(jd)).toBe(HOME);
    }
  );

  test("a state still wins over remote -- Remote - Austin, TX is a Texas role", () => {
    expect(at("Remote - Austin, TX")).toBe("United States");
  });
});

describe("resumeLocation -- the posting is elsewhere", () => {
  test.each([
    "Austin, TX",
    "New York, NY",
    "Seattle, WA",
    "London, UK",
    "Bengaluru, India"
  ])("prints United States for %p", (jd) => {
    expect(at(jd)).toBe("United States");
  });
});

describe("resumeLocation -- nothing to go on", () => {
  test.each([null, undefined, "", "   ", "Unknown"])(
    "prints United States for %p rather than guessing",
    (jd) => {
      expect(at(jd)).toBe("United States");
    }
  );
});

describe("resumeLocation -- the home state is read from the profile", () => {
  test("someone in Austin keeps Austin for a Dallas posting", () => {
    expect(resumeLocation("Austin, TX", "Dallas, TX")).toBe("Austin, TX");
  });

  test("someone in Austin falls back for a Boston posting", () => {
    expect(resumeLocation("Austin, TX", "Boston, MA")).toBe("United States");
  });

  test("a profile with no usable state always falls back", () => {
    expect(resumeLocation("", "Boston, MA")).toBe("United States");
    expect(resumeLocation(undefined, "Remote")).toBe("United States");
  });
});
