/**
 * One-page content budget.
 *
 * The model is told these caps in its prompt, but prompts are advisory -- this
 * clamp is authoritative and runs before anything is rendered. It also backfills
 * company/location/dates straight from the master profile so a hallucinated or
 * reformatted date can never reach the page.
 */

const CAPS = {
  summaryChars: 340,
  skillGroups: 5,
  skillItems: 10,
  roles: 3,
  bulletsNewest: 5,
  bulletsOther: 4,
  bulletChars: 190,
  projects: 3,
  projectChars: 200,
  education: 2
};

export function clampTailored(tailored, profile) {
  const t = tailored || {};

  return {
    summary: trim(t.summary || profile.summary, CAPS.summaryChars),

    skills: (t.skills || [])
      .filter((g) => g && g.category && (g.items || []).length)
      .slice(0, CAPS.skillGroups)
      .map((g) => ({
        category: String(g.category),
        items: g.items.map(String).slice(0, CAPS.skillItems)
      })),

    experience: (t.experience || [])
      .slice(0, CAPS.roles)
      .map((role, index) => {
        const master = matchByName(role.company, profile.experience || [], "company");
        // An employer absent from the master profile is a hallucination. Drop it.
        if (!master) return null;

        const limit = index === 0 ? CAPS.bulletsNewest : CAPS.bulletsOther;
        return {
          company: master.company,
          location: master.location,
          dates: master.dates,
          title: pickTitle(role.title, master),
          bullets: (role.bullets || [])
            .filter(Boolean)
            .slice(0, limit)
            .map((b) => trim(String(b).replace(/\s+/g, " "), CAPS.bulletChars))
        };
      })
      .filter(Boolean),

    projects: (t.projects || [])
      .filter((p) => p && p.name)
      .slice(0, CAPS.projects)
      .map((p) => ({
        name: String(p.name),
        tech: (p.tech || []).map(String).slice(0, 6),
        bullet: trim(String(p.bullet || "").replace(/\s+/g, " "), CAPS.projectChars)
      })),

    education: (t.education || profile.education || [])
      .slice(0, CAPS.education)
      .map((e) => {
        const master = matchByName(e.school, profile.education || [], "school");
        // Same rule as employers: an unknown school is invented. Drop it.
        if (!master) return null;

        return {
          school: master.school,
          degree: master.degree,
          location: master.location,
          gpa: master.gpa,
          dates: master.dates
        };
      })
      .filter(Boolean)
  };
}

/** Only accept a title the master profile actually offers for that role. */
function pickTitle(proposed, master) {
  if (!master) return proposed || "";
  const options = master.titleOptions || [master.defaultTitle];
  const hit = options.find((o) => norm(o) === norm(proposed));
  return hit || master.defaultTitle || options[0] || "";
}

/**
 * Resolve a model-supplied name back to its master-profile entry: exact match
 * first, then a conservative substring match for reformatted names. Anything
 * that resolves to nothing is treated as invented and dropped by the caller.
 */
function matchByName(name, list, key) {
  const target = norm(name);
  if (!target) return null;

  const exact = list.find((m) => norm(m[key]) === target);
  if (exact) return exact;

  // Only fuzzy-match names long enough for a substring test to mean something.
  if (target.length < 4) return null;

  return (
    list.find((m) => {
      const candidate = norm(m[key]);
      return candidate.includes(target) || target.includes(candidate);
    }) || null
  );
}

function norm(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Shorten to `max`, preferring a clean clause boundary.
 *
 * A trailing ellipsis on a resume reads as a mistake rather than as brevity, so
 * cut at the last sentence end, then the last clause comma, and only fall back
 * to a hard word-boundary cut when neither leaves enough of the text intact.
 */
function trim(text, max) {
  const s = String(text || "").trim();
  if (s.length <= max) return s;

  const head = s.slice(0, max);

  const sentence = Math.max(head.lastIndexOf("."), head.lastIndexOf(";"));
  if (sentence > max * 0.5) return `${s.slice(0, sentence).trimEnd()}.`;

  const clause = head.lastIndexOf(",");
  if (clause > max * 0.65) return `${s.slice(0, clause).trimEnd()}.`;

  const cut = head.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
