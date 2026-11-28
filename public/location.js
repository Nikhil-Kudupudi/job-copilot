/**
 * What the resume's contact line should say.
 *
 * A Boston address on an Austin posting is a relocation question the recruiter
 * answers for you in about seven seconds. "United States" says you are eligible
 * to work there and leaves the question open. When the role IS in your state,
 * being local is an advantage worth stating, so the city stays.
 *
 * Built on normaliseLocation rather than a package: us-state-codes and
 * states-us map state names to codes and nothing else -- neither knows
 * "Remote - US", "Somerville-MA", or that "Boston" implies MA, which is the
 * actual work here.
 */

import { normaliseLocation } from "./locations.js";

/** Printed when the posting is anywhere but home, or says nothing at all. */
export const FALLBACK = "United States";

/**
 * @param {string} profileLocation  your own location, e.g. "Boston, MA"
 * @param {string} jobLocation      the posting's location, as extracted
 * @returns {string} the contact line's location
 */
export function resumeLocation(profileLocation, jobLocation) {
  const home = normaliseLocation(profileLocation);

  // No identifiable home state means there is nothing to match against, so
  // there is no case in which claiming the city helps.
  if (home.kind !== "state") return FALLBACK;

  const job = normaliseLocation(jobLocation);

  // A state wins over "remote" inside normaliseLocation already, so
  // "Remote - Austin, TX" arrives here as Texas and correctly falls back.
  if (job.kind === "state" && job.key === home.key) return profileLocation;
  if (job.kind === "remote") return profileLocation;

  return FALLBACK;
}
