# Phase 3 — Resume format

Two corrections to what the generator puts on the page, plus the two Harvard
rules that are checkable.

Tasks 3.1–3.3 touch the resume renderers, not the tracker, and are independent
of Phases 1, 2 and 4. Task 3.4 needs the packages installed in Phase 1 Task 1.1,
so either run that task first or do 3.4 after Phase 1.

**Out of scope, explicitly:** spacing, margins, type scale, section order,
bullets-vs-prose, entry layout, date format. The current tight, fully-filled
one-page layout is correct. No task here may make the page less full or push it
to two pages.

---

## Task 3.1 — Delete the role + skills tagline

**What it does.** Removes the bold line under your name —
`Data Engineer  |  Python · SQL · PySpark/Spark · Polars · PyArrow · Spark Streaming`.

**Why.** Harvard's sample header is the name and one contact line, nothing else.
The line also duplicates the SKILLS section four lines further down, and it
restates a title the posting already knows. It costs two lines of a page that is
fighting for room.

**Process.**

1. Delete `buildHeadline()` (`public/app.js`, around line 103) and the
   `state.headline` field it populates (around line 19 and line 85).
2. Drop the `{ headline }` option from both `buildResumePdf` and
   `buildResumeDocx` calls (`public/app.js`, around lines 89 and 157).
3. `public/resume-pdf.js`: remove the `headline` parameter from `layout()`, the
   block that draws it (around lines 136–141), the `cfg.headline` type size
   (around line 113), and the parameter from every `layout()` call site
   (lines 34, 59, 65, 72).
4. `public/resume-docx.js`: remove the `headline` const (around line 32) and the
   paragraph it builds (around lines 44–51).
5. `public/app.js`: remove the `.r-headline` div from the HTML preview (around
   line 288). Remove the now-unused `.r-headline` rule from `public/styles.css`.
6. `profile.json`'s `headline: "Data Engineer"` key stays. It is still the
   fallback the scorer reads for title context. Only the *rendered* line goes.

**End goal.** Name, then straight to the contact row, in the PDF, the .docx and
the on-screen preview — all three.

**Verify.**

- `grep -rn "headline" public/` returns hits only in `profile.json` and
  wherever the scorer reads it. No hit in `resume-pdf.js`, `resume-docx.js`, or
  in `app.js`'s render path.
- Manual: generate a resume. The PDF's first lines are the name, then
  `<location> | email | phone`. No bold line between them.
- Manual: the on-screen preview matches the PDF — no tagline there either.
- Manual: the page is still **one page**, and the fill percentage reported in
  the hint has gone **up**, not down. Two reclaimed lines should be spent on
  content, not left as whitespace.

---

## Task 3.2 — `public/location.js`: the location rule

**What it does.** Decides what to print where the resume currently always says
`Boston, MA`.

**The rule.**

| Posting location | Resume prints |
| --- | --- |
| `Boston, MA` | `Boston, MA` |
| `Cambridge, MA` | `Boston, MA` |
| `Somerville-MA` | `Boston, MA` |
| `Massachusetts` | `Boston, MA` |
| `Remote`, `Remote - US`, `US Remote` | `Boston, MA` |
| `Austin, TX` | `United States` |
| `New York, NY` | `United States` |
| `London, UK` | `United States` |
| `Unknown`, empty, missing | `United States` |

**Why.** A Boston address on an Austin posting is a relocation question the
recruiter answers for you in seven seconds. `United States` says you are
eligible to work there and leaves the question open. When the role *is* in
Massachusetts, being local is an advantage worth stating.

**Process.**

1. New `public/location.js` exporting
   `resumeLocation(profileLocation, jobLocation)`.
2. Reuse `normaliseLocation` from `public/locations.js` — it already collapses
   `Boston` / `Boston, MA` / `Cambridge, MA` / `Massachusetts` onto one key and
   recognises the remote spellings. Do not write a second location parser; that
   is the drift this project is removing.
   This is the one place the library-first policy does not apply, and
   deliberately: `us-state-codes` and `states-us` map state names to codes and
   nothing else — neither knows `Remote - US`, `Somerville-MA`, or that `Boston`
   implies `MA`. Installing one would mean re-writing by hand the part that is
   already working in production.
3. Derive the home state from `profileLocation` rather than hardcoding `MA`, so
   moving changes one line of `profile.json` and nothing else.
4. Return `profileLocation` verbatim when the posting normalises to the home
   state **or** to `Remote (US)`. Return `'United States'` otherwise, including
   for anything unparseable, empty or nullish.
5. Non-US postings (`London, UK`) return `'United States'` — the point of the
   fallback is work eligibility, not geography.

**End goal.** One pure, tested function that both renderers and the preview
call.

**Verify.** `test/location.test.js`, every row of the table above as a case,
with `profileLocation = 'Boston, MA'`. Plus:

- `resumeLocation('Boston, MA', null)` → `'United States'`
- `resumeLocation('Boston, MA', '')` → `'United States'`
- `resumeLocation('Boston, MA', 'Boston, MA (Hybrid)')` → `'Boston, MA'`
- `resumeLocation('Austin, TX', 'Dallas, TX')` → `'Austin, TX'` — the home
  state is read from the profile, not assumed
- `resumeLocation('Austin, TX', 'Boston, MA')` → `'United States'`

Write these before `public/location.js` exists; the first run must fail on the
missing module.

---

## Task 3.3 — Wire the location into the three renderers

**What it does.** Makes the rule actually show up on the page.

**Process.**

1. `public/app.js`: compute `resumeLocation(profile.contacts.location, state.analysis?.location)`
   once, where `state.headline` used to be computed, and pass it as an option to
   both renderers.
2. `public/resume-pdf.js` around line 145: `row1` takes the passed location
   instead of `c.location`.
3. `public/resume-docx.js` around line 54: the same.
4. `public/app.js`'s HTML preview: the same, so what you review is what you
   send.
5. **Nothing else moves.** `budget.js` keeps re-pinning each role's and school's
   own location verbatim from `profile.json` — Northwind Analytics is still in Boston
   even when the header says `United States`. Only the contact line changes.

**End goal.** All three outputs agree, and they agree with the posting.

**Verify.**

- Manual: paste an **Austin, TX** posting, generate. Contact line reads
  `United States | alex.rivera@example.com | …`. The Northwind Analytics entry still
  reads `Boston, MA`. Check the .docx too, not just the PDF.
- Manual: paste a **Cambridge, MA** posting, generate. Contact line reads
  `Boston, MA`.
- Manual: paste a posting with no stated location. Contact line reads
  `United States`.
- Manual: the preview, the PDF and the .docx show the same string in all three
  cases.

---

## Task 3.4 — The two Harvard writing checks

**What it does.** Surfaces two things Harvard's sample annotates in the margin,
as warnings on the generated resume — not as silent rewrites.

**Why warnings and not fixes.** Harvard's own guidance is that generated text is
"a suggested edit, not a final product", and that you must "be able to speak to
every line". A check that quietly reworded a bullet would be the generator
becoming the primary author. A check that points at a line and lets you decide
is the tool doing its job.

**Runs server-side.** `src/writing.js` is imported by
`functions/api/tailor.js`, which already has the tailored content in hand. That
placement is deliberate: `compromise` is ~250 KB and has no business in a page
whose job is to render a PDF. The endpoint returns `warnings` alongside
`content`; the browser only displays them.

**Process.**

1. New `src/writing.js` exporting `checkBullets(content)`, returning
   `[{ kind, message, where }]`.
2. **Verb repetition** — Harvard's sample annotates "Use different verbs."
   Take the **first** verb of each bullet, `nlp(bullet).verbs().first()`, and
   lemmatise it with `.toInfinitive()`. Report any infinitive opening more than
   one bullet, naming the roles.

   *Opening verb only, deliberately.* `.verbs()` returns every verb in the
   sentence, and the house style is metric-first prose stuffed with secondary
   verbs — "Raised … **using** probabilistic matching", "Cut … **by building**
   an automated pipeline". Checking all of them would flag a shared `use` or
   `build` on nearly every resume, and a warning that always fires is worse
   than no warning. The rule being enforced is "don't open two bullets the same
   way", which is what Harvard's annotation means.

   This is still the library doing the work: `compromise` is what finds the
   verb and what collapses `Built` / `Building` / `builds` onto one lemma. What
   is forbidden is comparing raw first words as strings.

3. **Scope.** Experience bullets and project description lines only. Not the
   summary — it is one paragraph, it cannot repeat itself across bullets, and
   the prompt deliberately asks it to lead with the headline metric. Not the
   skills block, for the same reason `emphasis.js` skips it.
4. **Numeral consistency** — "Be consistent presenting data. Use either
   numerals or words but not both." Use `words-to-numbers` with
   `{ fuzzy: false }` on each bullet: a bullet it converts contains a
   spelled-out number. Flag those only when other bullets use digits. Digits are
   the house style here — `emphasis.js` bolds them — so the message names the
   bullet and the replacement. Do not write a number-word list. Same scope as
   step 3.
5. Return the warnings from `/api/tailor` and render them next to the existing
   one-page hint in the wizard, in the same inline-hint style. Never block
   generation; never alter the content.

   `/api/tailor` currently returns the tailored object at the **top level**, not
   wrapped. Adding `warnings` means either nesting it as `{ content, warnings }`
   or adding a reserved top-level key. Nest it — a reserved key that collides
   with a future schema field is the worse failure — and update the one caller
   in `public/app.js` accordingly.
6. Also add "open each bullet with a distinct strong verb" to Agent B's prompt
   in `functions/api/tailor.js`, so most of these never fire. The check is the
   backstop, the prompt is the fix.

**End goal.** Two Harvard rules become something you can see, on the resume you
are about to send.

**Verify.** `test/writing.test.js`, pure:

- Two bullets both starting `Built` → one `verb-repeat` finding naming both.
- Two bullets starting `Built` and `Building` → **one** finding. Same verb;
  `compromise` collapses them, which is exactly why it is here rather than a
  string comparison.
- `Built` and `Delivered` → no finding.
- Five bullets, all different opening verbs → no findings.
- Two bullets opening with different verbs but **both containing** `using` —
  → no finding. Secondary verbs are not checked, and this case is the reason.
- A summary paragraph opening with the same verb as a bullet → no finding.
  The summary is out of scope.
- Bullets containing `20M+ records` and `2 weeks` alongside one containing
  `two weeks` → one `numeral-style` finding pointing at the `two weeks` bullet.
- All bullets using digits → no `numeral-style` finding.
- All bullets spelling numbers in words → no finding. The rule is
  *consistency*; a uniformly worded resume is consistent, just not the house
  style.
- `checkBullets({})` and `checkBullets(null)` → `[]`, no throw.

Manual: generate against a real posting and confirm the warnings appear inline,
generation still completes, and the PDF bytes are unaffected by whether a
warning fired.

---

## Phase 3 done when

`npm test` passes, and a resume generated against an out-of-state posting has no
tagline, reads `United States`, is still one page, and is **at least as full** as
before this phase.
