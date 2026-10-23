/**
 * Job type is two dimensions, not one.
 *
 * The sheet's `jobType` column has been holding both at once -- the Chrome
 * extension wrote work arrangement ("On site", "Hybrid", "Remote") while the
 * Apply button wrote employment type ("Full-time"). Charting that column as a
 * single axis adds apples to oranges.
 *
 * They are now tracked separately: new rows carry an explicit `arrangement`,
 * and `jobType` means employment type only. Older rows have neither, so both
 * dimensions are ALSO derived from whatever text is on the row -- otherwise
 * every historical application reads as "Not stated".
 *
 * Derivation order per dimension is explicit field first, then the fields most
 * likely to mention it. The first pattern that matches wins, so the lists are
 * ordered by specificity: "Hybrid" is checked before "Remote" because a hybrid
 * posting routinely says both, and "Internship" before "Full-time" because a
 * full-time internship is an internship.
 */

const NOT_STATED = "Not stated";

const ARRANGEMENT = [
  ["Hybrid", /\bhybrid\b/i],
  ["Remote", /\bremote\b|\bwork from home\b|\bwfh\b|\bfully distributed\b/i],
  ["On site", /\bon[\s-]?site\b|\bonsite\b|\bin[\s-]?office\b|\bin[\s-]?person\b/i]
];

const EMPLOYMENT = [
  ["Internship", /\bintern\b|\binternship\b|\bco[\s-]?op\b/i],
  ["Contract", /\bcontract\b|\bcontractor\b|\bc2c\b|\b1099\b|\btemporary\b|\btemp\b|\bfreelance\b/i],
  ["Part-time", /\bpart[\s-]?time\b/i],
  ["Full-time", /\bfull[\s-]?time\b|\bpermanent\b|\bfte\b/i]
];

/**
 * @param {object} row a sheet row
 * @returns {{arrangement: string, employment: string}}
 */
export function classify(row) {
  return {
    arrangement: pick(ARRANGEMENT, row.arrangement, [row.jobType, row.location, row.title]),
    // jobType is a source rather than authoritative here: historically it held
    // arrangement values, and a "Full-time" there must not mask an intern title.
    employment: pick(EMPLOYMENT, null, [row.jobType, row.title, row.experience])
  };
}

/** Classify free text on its own -- used when extracting from a job description. */
export function classifyText(text) {
  return {
    arrangement: pick(ARRANGEMENT, null, [text]),
    employment: pick(EMPLOYMENT, null, [text])
  };
}

/**
 * An explicitly recorded value is authoritative. Failing that, the most
 * specific label found in ANY source wins -- patterns are scanned outermost so
 * field order cannot beat specificity.
 */
function pick(patterns, explicit, sources) {
  const direct = matchOne(patterns, explicit);
  if (direct) return direct;

  for (const [label, pattern] of patterns) {
    if (sources.some((source) => pattern.test(String(source ?? "")))) return label;
  }
  return NOT_STATED;
}

function matchOne(patterns, value) {
  const text = String(value ?? "").trim();
  if (!text) return null;

  for (const [label, pattern] of patterns) {
    if (pattern.test(text)) return label;
  }
  return null;
}

export const LABELS = {
  arrangement: ARRANGEMENT.map(([label]) => label),
  employment: EMPLOYMENT.map(([label]) => label),
  notStated: NOT_STATED
};
