/**
 * Metric emphasis -- splits text into bold/normal runs so numbers carry weight.
 *
 * Recruiters average ~7.4 seconds on a first pass and scan in an F-pattern, so
 * the quantified outcome has to survive a glance rather than a read. Bolding
 * only the numbers keeps the emphasis "strategic" instead of decorative: a
 * resume where everything is bold is a resume where nothing is.
 *
 * Applied to prose only (summary, experience bullets, project lines) -- never to
 * the skills block, where stray digits like "SCD Type 1/2" would add noise.
 */

/**
 * A number with optional currency, thousands separators, scale/unit suffix and
 * trailing "+", optionally followed by one unit word ("6 states", "24 hours").
 *
 * The lookbehind stops mid-identifier digits from matching, so instance names
 * like "ml.t3.medium" are left alone.
 */
const METRIC =
  /(?<![A-Za-z.\d])\$?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|[x×]|M|K|B|GB|TB))?\+?(?:\s(?:states?|clients?|records?|days?|weeks?|hours?|minutes?|months?|years?|rows?|layers?))?/g;

/**
 * @param {string} text
 * @returns {{text: string, bold: boolean}[]} runs in document order
 */
export function emphasize(text) {
  const source = String(text ?? "");
  const runs = [];
  let cursor = 0;

  for (const match of source.matchAll(METRIC)) {
    if (match.index > cursor) {
      runs.push({ text: source.slice(cursor, match.index), bold: false });
    }
    runs.push({ text: match[0], bold: true });
    cursor = match.index + match[0].length;
  }

  if (cursor < source.length) {
    runs.push({ text: source.slice(cursor), bold: false });
  }

  return runs.length ? runs : [{ text: source, bold: false }];
}

/** Convenience for the HTML preview. `escape` keeps this module markup-agnostic. */
export function emphasizeHtml(text, escape) {
  return emphasize(text)
    .map((run) => (run.bold ? `<b>${escape(run.text)}</b>` : escape(run.text)))
    .join("");
}
