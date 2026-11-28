/**
 * Two of Harvard's annotations, checked against the tailored resume.
 *
 *   "Use different verbs."
 *   "Be consistent presenting data. Use either numerals or words but not both."
 *
 * These are warnings, never rewrites. Harvard's own guidance is that generated
 * text is "a suggested edit, not a final product" and that you must be able to
 * speak to every line; a check that quietly reworded a bullet would make the
 * generator the primary author. Pointing at a line and letting you decide is
 * the tool doing its job.
 *
 * Server-side: functions/api/tailor.js already holds the content, and
 * compromise is ~250 KB that has no business in a page whose job is to render
 * a PDF.
 */

import nlp from "compromise";

/**
 * Experience bullets and project lines only.
 *
 * Not the summary: it is one paragraph, it cannot repeat itself across
 * bullets, and the prompt deliberately asks it to lead with the headline
 * metric. Not the skills block, for the same reason emphasis.js skips it --
 * digits in "SCD Type 1/2" are not data.
 */
function collect(content) {
  const out = [];

  for (const role of content?.experience || []) {
    for (const text of role?.bullets || []) {
      if (text) out.push({ text: String(text), where: role.company || role.title || "Experience" });
    }
  }

  for (const project of content?.projects || []) {
    if (project?.bullet) out.push({ text: String(project.bullet), where: project.name || "Projects" });
  }

  return out;
}

/**
 * The base form of the verb a bullet OPENS with.
 *
 * Opening verb only, deliberately. compromise's .verbs() returns every verb in
 * the sentence, and the house style is metric-first prose full of secondary
 * verbs -- "Raised ... using probabilistic matching", "Cut ... by building an
 * automated pipeline". Checking all of them would flag a shared "use" or
 * "build" on nearly every resume, and a warning that always fires is one
 * nobody reads.
 *
 * compromise is what finds the verb and what collapses Built / Building /
 * builds onto one lemma. Comparing raw first words as strings is the thing
 * this replaces.
 */
function openingVerb(text) {
  const verb = nlp(text).verbs().first();
  if (!verb.found) return null;
  const infinitive = verb.toInfinitive().text().trim().toLowerCase();
  return infinitive || null;
}

function verbRepeats(bullets) {
  const seen = new Map();

  for (const bullet of bullets) {
    const verb = openingVerb(bullet.text);
    if (!verb) continue;
    if (!seen.has(verb)) seen.set(verb, []);
    seen.get(verb).push(bullet.where);
  }

  return [...seen.entries()]
    .filter(([, wheres]) => wheres.length > 1)
    .map(([verb, wheres]) => ({
      kind: "verb-repeat",
      message: `${wheres.length} bullets open with "${verb}". Harvard's sample says to use different verbs.`,
      where: [...new Set(wheres)].join(", ")
    }));
}

/**
 * Numbers spelled as words, via compromise's own tags: #TextValue is "two",
 * #NumericValue is "24".
 *
 * words-to-numbers was the obvious package for this and cannot be used: it
 * pulls in clj-fuzzy, whose UMD wrapper throws "Cannot use 'in' operator to
 * search for 'clj_fuzzy' in undefined" and stops the Workers runtime booting.
 * compromise is already here, already works on workerd, and names the
 * offending word, which words-to-numbers did not.
 */
const spelledNumbers = (text) => nlp(text).match("#TextValue").out("array");
const digitNumbers = (text) => nlp(text).match("#NumericValue").out("array");

function numeralStyle(bullets) {
  const spelled = bullets
    .map((bullet) => ({ ...bullet, words: spelledNumbers(bullet.text) }))
    .filter((bullet) => bullet.words.length);

  const anyDigits = bullets.some((bullet) => digitNumbers(bullet.text).length);

  // The rule is CONSISTENCY. A resume that spells every number out is
  // consistent -- just not the house style, which emphasis.js bolds.
  if (!spelled.length || !anyDigits) return [];

  return spelled.map((bullet) => ({
    kind: "numeral-style",
    message: `"${bullet.words.join('", "')}" is spelled out while other bullets use digits. Pick one and keep to it.`,
    where: bullet.where
  }));
}

/**
 * @param {object} content the tailored resume content
 * @returns {{kind: string, message: string, where: string}[]}
 */
export function checkBullets(content) {
  const bullets = collect(content);
  if (bullets.length < 2) return [];
  return [...verbRepeats(bullets), ...numeralStyle(bullets)];
}
