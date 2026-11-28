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
 * Runs in the browser, and `nlp` is passed in rather than imported.
 *
 * It cannot live in functions/: Pages builds this repo with no build command,
 * so it never installs node_modules and an npm import there fails the deploy
 * outright. The browser side already loads jsPDF and docx from esm.sh, so
 * compromise loads the same way -- see public/app.js.
 *
 * Injecting it rather than importing esm.sh here keeps the module testable:
 * vitest passes the installed devDependency, the page passes the CDN copy, and
 * both exercise the same code.
 */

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
 * The opening token is force-tagged as a verb before lemmatising. Two reasons,
 * both found by running this over the real profile.json:
 *   - .verbs().first() searches the WHOLE sentence, so "Reduced mismatch rates"
 *     and "Improved match rates" both came back as "rate" -- a statement about
 *     the text that was simply untrue.
 *   - compromise reads a sentence-initial "Cut" as a noun, so "Cut turnaround
 *     from 2 weeks" -- the prompt's own canonical example -- yielded no verb.
 * Every bullet here opens with a verb by construction, so asserting that is
 * safe, and it is what makes Built / Building / builds one lemma.
 */
function openingVerb(text, nlp) {
  const first = String(text).trim().split(/\s+/)[0];
  if (!first) return null;

  const doc = nlp(first);
  doc.match(".").tag("Verb");
  return doc.verbs().toInfinitive().text().trim().toLowerCase() || first.toLowerCase();
}

function verbRepeats(bullets, nlp) {
  const seen = new Map();

  for (const bullet of bullets) {
    const verb = openingVerb(bullet.text, nlp);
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
 *
 * #TextValue over-matches in two ways that produced nonsense warnings on the
 * real profile.json, so both are filtered out here:
 *   - the leading half of a hyphenated compound -- "third-party" surfaced as
 *     "third-", "one-person" as "one-". Neither is a number.
 *   - "zero", which is a quantity in "zero downtime" but is never the kind of
 *     figure the digits-or-words rule is about.
 */
const IGNORED_WORD_NUMBERS = new Set(["zero"]);

function spelledNumbersWith(nlp) {
  return (text) => nlp(text)
    .match("#TextValue")
    .out("array")
    .map((word) => word.trim())
    // A trailing hyphen means compromise split a compound; the match is a
    // word fragment, not a number.
    .filter((word) => !word.endsWith("-"))
    .filter((word) => !IGNORED_WORD_NUMBERS.has(word.toLowerCase().replace(/[^a-z]/g, "")));
}

function numeralStyle(bullets, nlp) {
  const spelledNumbers = spelledNumbersWith(nlp);
  const digitNumbers = (text) => nlp(text).match("#NumericValue").out("array");

  const spelled = bullets
    .map((bullet) => ({ ...bullet, words: spelledNumbers(bullet.text) }))
    .filter((bullet) => bullet.words.length);

  const anyDigits = bullets.some((bullet) => digitNumbers(bullet.text).length);

  // The rule is CONSISTENCY. A resume that spells every number out is
  // consistent -- just not the house style, which emphasis.js bolds.
  if (!spelled.length || !anyDigits) return [];

  return spelled.map((bullet) => ({
    kind: "numeral-style",
    message: `"${bullet.words.join('", "')}" is spelled out in "${bullet.text.slice(0, 50)}…" while other bullets use digits. Use digits.`,
    where: bullet.where
  }));
}

/**
 * @param {object} content the tailored resume content
 * @param {Function} nlp     compromise, from esm.sh in the page or node_modules in tests
 * @returns {{kind: string, message: string, where: string}[]}
 */
export function checkBullets(content, nlp) {
  const bullets = collect(content);
  if (bullets.length < 2 || typeof nlp !== "function") return [];
  return [...verbRepeats(bullets, nlp), ...numeralStyle(bullets, nlp)];
}
