# Job Copilot

Paste a job description &rarr; get an honest fit score &rarr; get a tailored **one-page** resume
(PDF + editable .docx) &rarr; click **Apply** and the application is archived and logged to the
Google Sheet your job-tracker dashboard already reads.

Your only manual steps: find the job, review the resume, submit it on the company's site.

```
Browser (Cloudflare Pages)                 Pages Functions (backend)
  1 paste JD + job URL   ───── POST ─────▶  /api/analyze   Agent A: extract posting fields
  2 read the verdict                        /api/tailor    Agent B: tailor resume content
  3 generate + review    ◀──── JSON ─────   (PDF/.docx are rendered in the browser)
  4 Apply                ───── POST ─────▶  /api/apply     archive to R2 → upsert sheet row
                                            /resume/:id    stream the archived file back
```

## Why the resume is rendered in the browser

Cloudflare's runtime is not full Node, and the document libraries are happiest in a browser.
Rendering client-side removes that risk entirely, gives you an instant preview, and still
produces real `Blob` bytes &mdash; so the exact file you reviewed is what gets archived to R2.

Both outputs come from one tailored-content JSON:

| File | Built by | Purpose |
| --- | --- | --- |
| `.pdf` | `public/resume-pdf.js` (jsPDF) | What you submit. Real selectable text, so ATS parsers can read it. One page, ~0.47in margins. |
| `.docx` | `public/resume-docx.js` (docx) | For hand-tweaking wording in Word before submitting. |

## One-page guarantee

There is no layout engine to measure against, so fit is enforced two ways:

1. **Prompt caps** &mdash; Agent B is told the exact budget (bullets per role, characters per bullet).
2. **`public/budget.js`** &mdash; an authoritative clamp that truncates anything over budget and
   **backfills company, location, dates, degree and GPA verbatim from `profile.json`**, so a
   reworded date can never reach the page.

The PDF renderer then measures its own layout and steps the type scale down, dropping optional
projects before it ever spills onto a second page.

## Why the fit score is computed, not asked

The model used to return the score. It was not repeatable: three identical requests at
`temperature: 0` came back **65 / 68 / 72**, and the 72 crossed the apply threshold while the
others said "maybe". No fallback was involved &mdash; hosted inference just varies run to run, and
temperature cannot remove that.

So `src/score.js` computes the number from the posting text instead. It is a pure function of
(job description, `profile.json`), which makes the same posting always score the same &mdash; verified
over 200 runs, and 81/81/81 through the live endpoint where it was previously 65/68/72.

| Component | Weight | How |
| --- | --- | --- |
| Skill coverage | 60 | Fraction of the technologies the posting names that your profile claims. Compound entries resolve, so "medallion (bronze/silver/gold) modeling" answers for `medallion`. |
| Seniority fit | 25 | Smallest stated years requirement vs your `yearsExperience`; four years beyond zeroes it. Scaled by title (`principal/staff` 0.4, `lead` 0.6, `senior` 0.85). |
| Domain fit | 15 | Insurance / financial-services vocabulary in the posting. |

Hard blockers &mdash; security clearance, US-citizen-only, "no visa sponsorship" &mdash; multiply the total
by **0.45** and are named in the rationale. Thresholds: **70+** apply, **50&ndash;69** maybe, below that skip.

### Reading the years requirement

Matching any `N years` in the posting reads marketing copy as a requirement. A CarGurus internship
boasting it had "been **profitable for over 15 years**" was scored as demanding 15 years, which
zeroed the seniority component and turned an over-qualified match into a skip.

A number only counts as a requirement when it sits in requirement context:

| Counted | Ignored |
| --- | --- |
| `4+ years of professional experience` | `profitable for over 15 years` |
| `3+ years experience` | `founded 20 years ago` |
| `minimum 5 years`, `at least 6 years in data engineering` | `10 years in business` |
| `2-4 years of experience`, `3 years' experience` | `served customers for 12 years` |

`years in …` is the ambiguous one &mdash; "6 years in data engineering" is a requirement while "10 years
in business" is a boast &mdash; so a short list of company-age nouns (`business`, `operations`,
`existence`, `service`, `profitability`, `the market`) is excluded explicitly.

**Internships skip the years check entirely**, including the model-supplied hint. An internship has
no years requirement, and scoring one on years penalises the candidate for being over-qualified.
`internship: true` appears in the breakdown and the rationale says so.

If the posting names no technology the vocabulary recognises, coverage is **not** treated as a
half-match; it scores low and the result is flagged `lowSignal`, because an unrecognised posting is
not the same as an even one. The rationale is generated from these same numbers, so it can never
contradict the score. Tune the weights, vocabulary and thresholds at the top of `src/score.js`.

The verdict card shows the whole calculation &mdash; points earned per component, then three chip
groups:

- **You match** &mdash; recognised technologies your profile claims.
- **Gaps** &mdash; recognised technologies it does not.
- **Named in the posting but not scored** &mdash; technologies the model saw that the vocabulary does
  not know. These are the scorer's blind spots: if something important keeps showing up here, add it
  to `VOCABULARY` in `src/score.js`. (This group is what caught `github actions` failing to match
  because of a sentence-ending period.)

The card reads its weights and per-component points from the scorer rather than restating them, so
retuning `src/score.js` updates the UI automatically.

### The vocabulary

`VOCABULARY` holds ~276 terms across languages, processing engines, warehouses, ingestion, modelling,
orchestration, streaming, data quality, catalog, BI, databases, cloud, MLOps, LLM tooling, platform
and backend. It is wrapped in a `Set`, so adding a term that already exists is harmless.

Two things to keep in mind when extending it:

- **Adding tools you do not have lowers your scores, correctly.** A term in the posting that the
  profile cannot claim becomes a counted gap instead of being invisible. Adding Fivetran and Monte
  Carlo moved one sample posting from 76 to 71 &mdash; the 76 was flattering, not accurate.
- **Avoid short or ordinary words.** Matching is whole-term over the posting text, so a two-letter
  entry like `go` fires on "we go fast" and invents a gap. `golang` is in the list; bare `go` is
  deliberately not, and the same reasoning rules out `mode`, `sigma`, `cube` and `coalesce` as
  product names.

The model still does what it is reliably good at: extracting company, title, location, type,
stated experience and salary for display and tracking.

## Setup

### 1. Install

```bash
npm install
```

### 2. Model key

Free Gemini key from <https://aistudio.google.com/apikey>, then:

```bash
cp .dev.vars.example .dev.vars
```

Put the key in `MODEL_API_KEY`, and your deployed Apps Script `/exec` URL (see [The Apps Script](#the-apps-script)) in `APPS_SCRIPT_URL`.

### 3. R2 bucket (for archiving resumes)

```bash
npx wrangler r2 bucket create job-copilot-resumes
```

Keep the bucket **private** &mdash; resumes are served through `/resume/:id`, never a public `r2.dev` URL.

### 4. Run it

```bash
npm run dev
```

Open the URL wrangler prints (usually <http://localhost:8788>).

## Deploy to Cloudflare Pages

```bash
git remote add origin git@github.com:Nikhil-Kudupudi/job-copilot.git
git push -u origin main
```

Then in the Cloudflare dashboard: **Workers &amp; Pages &rarr; Create &rarr; Pages &rarr; Connect to Git**,
pick the repo, production branch `main`, build output `public`.

**Build settings.** Framework preset **None**, build command **empty**. There is nothing to compile:
`public/` is already servable, `dependencies` is empty (jspdf and docx load from a CDN at runtime),
and Cloudflare bundles `functions/` itself. A framework preset prefills `npm run build`, which does
not exist here and fails the deploy.

**Deploy command.** Leave it empty too &mdash; a Pages Git integration publishes the output directory on
its own. Cloudflare may auto-detect the `deploy` script and prefill it, which then fails with
`wrangler: not found`, because wrangler is a local devDependency and is not on `PATH` in the build
container's plain `sh`. If the field cannot be left empty, use `npx wrangler pages deploy` (the
package scripts are written with `npx` for this reason).

In the project's settings add:

- **Variables and Secrets**: `MODEL_API_KEY`, `APPS_SCRIPT_URL` (as encrypted secrets)
- **R2 bindings**: `RESUMES` &rarr; `job-copilot-resumes`

Every push to `main` redeploys.

> **`public/profile.json` in this repo is sample data.** Replace it with your own before
> generating anything real &mdash; and keep your copy out of git, since it holds your email,
> phone and address:
>
> ```bash
> git update-index --skip-worktree public/profile.json
> ```
>
> That keeps your edits local while leaving the sample committed, so the build still works for
> anyone who clones. Undo it with `--no-skip-worktree` if you ever need to change the sample.

> **Recommended:** put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/)
> in front of the Pages project (free, email-gated to you). Otherwise anyone who finds the URL can
> spend your model quota.

## Swapping the model

Config only &mdash; every provider below speaks the OpenAI Chat Completions shape, so no code changes:

| Provider | `MODEL_BASE_URL` | `MODEL_NAME` |
| --- | --- | --- |
| Gemini (default) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.6-flash` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| OpenRouter | `https://openrouter.ai/api/v1` | any |

Defaults live in `wrangler.toml`; override them there or in the Pages dashboard.

### Surviving the free tier

Individual Gemini models return `503 UNAVAILABLE` for long stretches, so `src/model.js` has
three layers of resilience:

1. **Retry** the same model up to 3 times with exponential backoff (transient spikes).
2. **Fall through** `MODEL_FALLBACKS` in order when a model stays down &mdash; or returns `404`
   because it was retired for newly created keys. A fallback that serves the request is logged.
3. **Re-ask in plain JSON mode** if a provider rejects `json_schema`.

Two gotchas worth knowing:

- Older names like `gemini-2.5-flash` still appear in the model list but are **gated off for new
  API keys** and return 404. `gemini-flash-latest` is not a safe default either &mdash; it tracks the
  newest, busiest model.
- To see what your key can actually use:

```bash
curl -H "x-goog-api-key: $KEY" https://generativelanguage.googleapis.com/v1beta/models
```

Reorder `MODEL_FALLBACKS` as capacity shifts.

## The dashboard

`/dashboard` reads the same sheet back through `GET /api/applications` (server-side, so the
`/exec` URL stays out of the browser) and summarises it. The table, search, status filter and
CSV export are carried over from the JobFill extension's tracker; the KPI tiles, per-month chart
and ranked breakdowns are new.

**Locations are grouped, not counted verbatim** (`public/locations.js`), or near-duplicates
fragment the ranking:

| Written as | Counted as |
| --- | --- |
| `Boston` · `Boston, MA` · `Cambridge, MA` · `Wakefield, MA` · `Massachusetts` | **Massachusetts** |
| `Remote` · `Remote - US` · `Work from home` | **Remote (US)** |
| `Toronto, ON` · `London, UK` | **Toronto** / **London** (non-US keeps the city) |

A state wins over "remote" when both appear, since `Remote - Boston, MA` is a state-based role.
On the real sheet this collapses four spellings into one bucket of 8.

**Why status is tiles, not a pie or stacked bar.** Offer (`#0ca30c`) and Rejected (`#d03b3b`)
measure a CVD ΔE of **4.1** — for a deuteranope they are the same colour. Reordering the palette
passes the check but destroys the Applied → Interview → Offer → Rejected reading order. So status
renders as separate tiles where the label carries the meaning and colour only reinforces it.
Every other chart is a single series, so each uses one hue and no legend; the heading names it.

> Watch the shared stylesheet: `styles.css` defines `.num` as the wizard's circular step badge.
> A `<td class="num">` in the dashboard silently inherited a 20px charcoal disc. Table cells use
> `.numeric`.

## The tracker contract

`/api/apply` POSTs to your **existing** Apps Script web app &mdash; no script changes needed. It uses
the `upsert` action and matches the `Applications` sheet headers exactly:

| Column | Filled with |
| --- | --- |
| `id` | a UUID, also the R2 object key &mdash; re-applying **updates** the row instead of duplicating it |
| `company` `title` `location` `jobType` `arrangement` `experience` | extracted by Agent A |
| `platform` | derived from the job URL host (Greenhouse, Lever, Workday, LinkedIn, &hellip;) |
| `url` | the job posting URL you pasted |
| `resume` | `https://<your-app>/resume/<id>` &mdash; the archived PDF |
| `status` | `Applied` |
| `appliedDate` `statusUpdatedAt` | ISO timestamp |
| `notes` | `Fit <score>/100 - <rationale>` |

The fit score rides in `notes` so the sheet schema stays untouched. To give it its own column,
add `'fitScore'` to the `HEADERS` array in the Apps Script and send it in `row`.

### Job type is two dimensions

`jobType` was holding both at once &mdash; the Chrome extension wrote work arrangement (`On site`,
`Hybrid`, `Remote`) while the Apply button wrote employment type (`Full-time`). They are now
separate: **`jobType` means employment type only**, and a new **`arrangement`** column carries where
the work happens.

`gas/Code.gs` already carries it:

```js
var HEADERS = ['id', 'company', 'title', 'location', 'jobType', 'arrangement',
               'experience', 'skills', 'platform', 'url', 'resume', 'status',
               'appliedDate', 'statusUpdatedAt', 'notes'];
```

`headerIndex_` appends any header the sheet does not have yet and maps by name rather than
position, so this is non-destructive and the order above does not need to match the sheet.
Until the deployment catches up, `upsertRows_` simply ignores the key &mdash; `/api/apply` already
sends it, so nothing breaks either way.

> **Never remove a name from `HEADERS`.** An earlier draft of this README printed this array
> without `skills`, which would have been destructive. `upsertRows_` builds a full-width row and
> writes every index the array names, so a column that is *in the sheet* but *not in `HEADERS`*
> is overwritten with `''` on every upsert &mdash; including every status change from the Tracker.
> `readRows_` stops returning it too, so the re-read-and-merge in `/api/applications` cannot
> recover it. Adding a name is safe; removing one destroys that column.

**Historical rows keep working regardless.** `public/jobdims.js` derives both dimensions from
whatever text a row carries (`arrangement` if present, else `jobType`, `location`, `title`), so the
rows written before the split still chart correctly. An explicit value always wins; failing that
the most specific label in any field wins, so a `Full-time` jobType cannot mask a
"Software Engineer **Intern**" title. On the existing sheet this recovers an arrangement for 12 of
13 rows and finds 3 internships that the `jobType` column never recorded.

`Not stated` is always sorted last in these charts, whatever its count &mdash; a gap in the data should
not outrank the categories the chart is about.

Because the call is server-side, the `/exec` URL never reaches the browser and there is no CORS
preflight. Apps Script answers a POST with a 302 to `script.googleusercontent.com`; `fetch`
follows it, so the JSON body arrives normally.

## The Apps Script

`gas/Code.gs` is the sheet's whole API, and the only backend both this app and the retired
Job Tracker ever had. It lives here now; before, it existed only inside the Apps Script editor.

### Deploying it

Paste it into the Sheet's **Extensions &rarr; Apps Script**, then
**Deploy &rarr; Manage deployments &rarr; &#9999; &rarr; Version: New version &rarr; Deploy**.

- *Execute as:* **Me**
- *Who has access:* **Anyone**

**Editing the script does nothing until you deploy a new version.** A deployment is pinned to a
code version, so the live `/exec` URL keeps serving the old code no matter how many times you save.
This is the single most common way to be confused by this setup.

### When it will not connect

| Symptom | Cause |
| --- | --- |
| `403 Forbidden` on `/exec` | The deployment is not public. *Who has access* must be **Anyone** and *Execute as* must be **Me** &mdash; "User accessing the web app" forces a login and 403s anonymous calls. |
| Worked, then stopped after you edited the script | You saved but did not deploy a **new version**. See above. |
| `Unknown action: ping` | The deployed copy is older than `gas/Code.gs`. Re-paste and deploy a new version. |
| `411 Length Required` from `curl` | curl on Windows drops the body when following Apps Script's 302. Not a server fault &mdash; use `GET /exec?action=list` to hand-test, or node's `fetch`. |

**The test that settles it:** paste the `/exec` URL into an incognito window. Incognito carries no
Google login, so `{"ok":true,"rows":[]}` there means the deployment is genuinely public. A sign-in
page or a 403 means it is not.

> **That URL is a credential.** It is unauthenticated and has full read/write on your sheet. Treat
> it like a password, keep it in `.dev.vars` and the Pages secrets, and rotate it by deploying a
> new version if it leaks.

## Status, and the 30-day rule

The Tracker's Status column is a dropdown. Picking a value POSTs to `/api/applications`, which
re-reads the sheet, merges your new status onto the row it just read, and writes that whole row
back. The re-read is what makes a full-row rewrite safe: `upsertRows_` would otherwise blank every
column the browser did not send, and the browser's copy can be minutes old.

The five statuses are **Applied &middot; In Progress &middot; Rejected &middot; Accepted &middot; No Reply**,
defined once in `public/status.js` and imported by both the page and the Functions.

**If a write fails**, the dropdown snaps back and says so. If the write may have *succeeded* and
only the reply went missing, the page re-reads the sheet and shows what is actually there rather
than guessing &mdash; "Could not confirm" rather than a false "Not saved".

**The 30-day rule.** On load, `GET /api/applications` reports which rows have sat at Applied or
In Progress for more than 30 days; the page writes those to **No Reply** and says which ones, above
the tiles. Two deliberate refusals:

- **`statusUpdatedAt` is not bumped** by the sweep, so "days idle" keeps reporting the row's true
  age. Picking No Reply *by hand* does bump it &mdash; that is a decision you just made, not an
  observation about silence. The browser never sends a timestamp; it sends `preserveTimestamp` and
  the server supplies the value from the row it read.
- **Blank or unrecognised statuses are never swept.** An unclassified cell is missing data, not an
  old application. It displays as Applied, and picking a status from the dropdown writes it.

**Only status is editable.** Everything else &mdash; a wrong company name, a bad URL &mdash; is fixed
in the Sheet directly, then **Refresh**.

## Layout

```
public/            static frontend + the master profile (served AND bundled into functions)
  profile.json       single source of truth for all resume content
  app.js             orchestrates analyze → tailor → apply
  budget.js          authoritative one-page clamp + verbatim backfill
  resume-pdf.js      one-page PDF renderer (measure, then draw)
  resume-docx.js     editable .docx renderer
  dashboard.html/.js/.css  tracker dashboard; status.js, location(s).js, jobdims.js, metrics.js feed it
gas/
  Code.gs            the Apps Script web app -- the sheet's entire API
functions/
  api/analyze.js     Agent A
  api/tailor.js      Agent B
  api/apply.js       R2 archive + sheet upsert
  api/applications.js  read the sheet back / update status (dashboard)
  resume/[id].js     streams an archived resume from R2
src/
  model.js           OpenAI-compatible provider adapter
  schema.js          structured-output schemas for both agents
  score.js           deterministic fit scoring (see below)
  stale.js           30-day No Reply rule
  http.js            JSON response helpers
test/                vitest suites (`npm test`)
specs/               phase-by-phase design specs
.claude/             Claude Code launch config for the dev server
```

## Editing your profile

`public/profile.json` is the only place resume content lives. Add bullets freely &mdash; the tailoring
agent **selects** from them per job, so a richer pool produces better-targeted resumes. It may
reword, re-order and drop, but it is instructed never to invent, and `budget.js` re-pins the
factual fields regardless.
