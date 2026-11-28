/**
 * The one status vocabulary, shared by the browser and the Pages Functions.
 *
 * It lives in public/ because pages_build_output_dir is "public" -- only that
 * directory is reachable from the browser, while Functions can import up into
 * it (functions/api/tailor.js already does, for profile.json). One file,
 * imported from both sides; never two copies.
 *
 * Three predicates, because they answer three different questions and the
 * places they disagree are exactly where bugs live:
 *
 *   isValidStatus  guards WRITES      -- strict; what the API will accept
 *   isKnownStatus  guards INFERENCE   -- did the sheet actually say something?
 *   normaliseStatus guards DISPLAY    -- always returns something renderable
 *
 * The 30-day sweep must use isKnownStatus, not normaliseStatus: a blank cell
 * normalises to "Applied", and sweeping it would write "No Reply" over data
 * nobody ever classified.
 */

/** Pipeline reading order. Also the dropdown order. */
export const STATUSES = ["Applied", "In Progress", "Rejected", "Accepted", "No Reply"];

/** Outcomes. The sweep never touches these. */
export const TERMINAL = new Set(["Rejected", "Accepted"]);

/** Still in play. The only statuses the sweep may change. */
export const OPEN = new Set(["Applied", "In Progress"]);

/**
 * Job Copilot used to write these before the vocabularies were merged.
 * Rows carrying them are read forward; nothing writes them any more.
 */
const LEGACY = { interview: "In Progress", offer: "Accepted" };

const CANONICAL = new Map(STATUSES.map((s) => [s.toLowerCase(), s]));

const key = (value) => String(value ?? "").trim().toLowerCase();

/**
 * True when the value names a status we recognise -- canonical or legacy.
 * False for blank, null and anything unrecognised, which is what lets callers
 * tell "the sheet said Applied" apart from "the sheet said nothing".
 */
export function isKnownStatus(value) {
  const k = key(value);
  return CANONICAL.has(k) || k in LEGACY;
}

/** Strict membership: what POST /api/applications will accept, spelling included. */
export function isValidStatus(value) {
  return typeof value === "string" && STATUSES.includes(value);
}

/** Always returns a renderable status. Unrecognised input reads as Applied. */
export function normaliseStatus(value) {
  const k = key(value);
  return CANONICAL.get(k) || LEGACY[k] || STATUSES[0];
}
