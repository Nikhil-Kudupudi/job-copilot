/**
 * Location normalisation for the dashboard.
 *
 * Raw postings write location a dozen ways -- "Boston, MA (Hybrid)", "Remote",
 * "Remote - US", "Massachusetts", "New York, NY". Counting those verbatim gives
 * a long tail of near-duplicates, so they collapse to one bucket each:
 *
 *   remote with no state named  ->  "Remote (US)"
 *   any US state identifiable   ->  that state ("Boston, MA" and "Massachusetts"
 *                                   both land on Massachusetts)
 *   anything else               ->  the city/!text as written, parentheticals dropped
 *
 * A state wins over "remote" when both appear, since "Remote - MA" is a
 * state-based role rather than an unplaced one.
 */

const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi",
  MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "Washington, D.C."
};

/** Full name -> code, for postings that spell the state out. */
const BY_NAME = Object.fromEntries(
  Object.entries(STATES).map(([code, name]) => [name.toLowerCase(), code])
);

/**
 * Major cities worth resolving to a state. Deliberately short: this is for
 * postings that name a well-known city with no state, not a geocoder.
 */
const CITY_STATES = {
  boston: "MA", cambridge: "MA", "new york": "NY", nyc: "NY", brooklyn: "NY",
  "san francisco": "CA", "los angeles": "CA", "san diego": "CA", "san jose": "CA",
  seattle: "WA", chicago: "IL", austin: "TX", dallas: "TX", houston: "TX",
  atlanta: "GA", denver: "CO", philadelphia: "PA", phoenix: "AZ", miami: "FL",
  "washington dc": "DC", washington: "DC", pittsburgh: "PA", portland: "OR",
  minneapolis: "MN", detroit: "MI", "salt lake city": "UT", nashville: "TN",
  charlotte: "NC", raleigh: "NC", columbus: "OH", "kansas city": "MO"
};

/**
 * @param {string} raw location text as the posting wrote it
 * @returns {{key: string, label: string, kind: "remote"|"state"|"other"|"unknown"}}
 */
export function normaliseLocation(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { key: "unknown", label: "Not stated", kind: "unknown" };

  const stripped = text.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const lower = stripped.toLowerCase();

  const code = findState(stripped, lower);
  if (code) return { key: code, label: STATES[code], kind: "state" };

  if (/\bremote\b|\bwork from home\b|\bwfh\b/.test(lower)) {
    return { key: "REMOTE_US", label: "Remote (US)", kind: "remote" };
  }

  // No state and not remote: keep the leading place name as written.
  const place = stripped.split(/[,|/]/)[0].replace(/[-–—]+$/, "").trim();
  if (!place) return { key: "unknown", label: "Not stated", kind: "unknown" };

  return { key: place.toLowerCase(), label: titleCase(place), kind: "other" };
}

function findState(stripped, lower) {
  // "Boston, MA" / "Boston, MA 02110"
  const afterComma = stripped.match(/,\s*([A-Za-z]{2})(?=\b|\s|$)/);
  if (afterComma) {
    const code = afterComma[1].toUpperCase();
    if (STATES[code]) return code;
  }

  // Spelled out: "Massachusetts", "New Hampshire"
  for (const [name, code] of Object.entries(BY_NAME)) {
    if (new RegExp(`\\b${name.replace(/\./g, "\\.")}\\b`).test(lower)) return code;
  }

  // A bare uppercase code anywhere: "MA", "Hybrid - NY"
  const bare = stripped.match(/\b([A-Z]{2})\b/);
  if (bare && STATES[bare[1]]) return bare[1];

  // Known city with no state attached.
  for (const [city, code] of Object.entries(CITY_STATES)) {
    if (new RegExp(`\\b${city}\\b`).test(lower)) return code;
  }

  return null;
}

function titleCase(value) {
  return value.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}
