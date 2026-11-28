/**
 * Dashboard arithmetic, kept apart from the rendering so it can be tested.
 *
 * dashboard.js calls init() at import time and reaches for `document`, which
 * makes everything in it unreachable from a plain node test. These are the
 * numbers on the headline tiles, so they are exactly the part worth asserting.
 */

import { OPEN, normaliseStatus } from "./status.js";

/** The status to render for a row. Never "Other" -- normaliseStatus has no gaps. */
export const statusOf = (row) => normaliseStatus(row?.status);

/** { [status]: count }, keyed by the normalised status. */
export function statusCounts(rows) {
  const counts = {};
  for (const row of rows) {
    const status = statusOf(row);
    counts[status] = (counts[status] || 0) + 1;
  }
  return counts;
}

/**
 * The four numbers behind the KPI tiles.
 *
 * `No Reply` counts as CLOSED. It is the outcome of a month of silence, not an
 * application still in play -- and counting it as open would make "Still open"
 * grow forever, so the 30-day sweep could never reduce the headline number.
 * That would defeat the point of having a sweep.
 *
 * `answered` is In Progress + Accepted: the applications where somebody on the
 * other side actually replied.
 */
export function kpiCounts(rows) {
  const counts = statusCounts(rows);
  const sum = (...statuses) => statuses.reduce((n, s) => n + (counts[s] || 0), 0);

  const total = rows.length;
  const open = [...OPEN].reduce((n, s) => n + (counts[s] || 0), 0);

  return { total, open, closed: total - open, answered: sum("In Progress", "Accepted") };
}
