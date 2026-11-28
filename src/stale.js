/**
 * The 30-day rule: applications that have sat untouched at an open status for
 * more than a month are reported as having gone quiet.
 *
 * Pure and server-side. `functions/api/applications.js` imports it; the browser
 * never does, which is what keeps date-fns out of the page.
 *
 * All date work goes through date-fns. Subtracting epoch milliseconds and
 * dividing by 86_400_000 is where the timezone and DST bugs live, and the
 * sheet's timestamps are whatever Apps Script and a human typing into a cell
 * happened to produce.
 */

import { differenceInCalendarDays, isValid, parseISO } from "date-fns";
import { OPEN, isKnownStatus, normaliseStatus } from "../public/status.js";

/** Days of silence before an open application is reported as No Reply. */
export const STALE_DAYS = 30;

/**
 * statusUpdatedAt wins: it is when the row last *changed*, which is what
 * "idle" means. appliedDate is the fallback for rows written before the
 * column existed.
 */
function idleSince(row) {
  for (const field of ["statusUpdatedAt", "appliedDate"]) {
    const value = row?.[field];
    if (!value) continue;
    const parsed = parseISO(String(value));
    if (isValid(parsed)) return parsed;
  }
  return null;
}

/**
 * @param {object[]} rows   rows as the Apps Script `list` action returns them
 * @param {Date}     now    injected, never read from the clock, so this is testable
 * @returns {{id: string, from: string, to: string}[]}
 */
export function findStale(rows, now = new Date()) {
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((row) => {
    // isKnownStatus, NOT normaliseStatus. A blank or unrecognised status
    // normalises to "Applied"; sweeping that would write "No Reply" over a
    // cell nobody ever classified -- the same mistake idleSince() avoids by
    // refusing to treat an undated row as an ancient one.
    if (!isKnownStatus(row?.status)) return [];

    const from = normaliseStatus(row.status);
    if (!OPEN.has(from)) return [];

    const since = idleSince(row);
    if (!since) return [];
    if (differenceInCalendarDays(now, since) <= STALE_DAYS) return [];

    return [{ id: row.id, from, to: "No Reply" }];
  });
}
