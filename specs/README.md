# Design: absorb Job Tracker into Job Copilot

Status: **awaiting approval** · Date: 2026-11-27

## Intent

Job Copilot and Job Tracker are two apps reading and writing the same Google
Sheet. Copilot creates applications (score a posting, tailor a resume, log the
row). Tracker is where you *live with* them afterwards — it is the only place
you can change an application's status from `Applied` to `Rejected`.

Copilot already grew a Tracker page (`public/dashboard.html`, commit `b68fdfa`)
that reads the same sheet, but it is read-only. The result is that one piece of
daily work — "I heard back, update the row" — still requires keeping a second
repo, a second deploy and a second URL alive.

This project moves that one capability across, so the Job Tracker repo can be
retired.

## Why now

The two codebases have already begun to disagree. Copilot split `jobType` into
`jobType` (employment type) + `arrangement` (work arrangement); Tracker still
writes work arrangement into `jobType`. Every week both stay alive, the sheet
accumulates rows in two different shapes. Consolidating stops the drift.

## Goals

1. Change an application's status from Copilot's Tracker page, and have it
   persist to the Google Sheet.
2. Use one status vocabulary everywhere, including the 30-day "No Reply" rule.
3. Generate resumes that follow the agreed format: no role/skills tagline, and
   a location that does not advertise a geography mismatch.
4. Leave the Job Tracker repo with nothing in it that is not also here, and
   prove it by running both apps against the same sheet.

## Non-goals

Things Job Tracker does that are deliberately **not** coming across:

- **Manual "Add Job"** — every row now originates from the Apply button.
- **Inline editing of any other cell** (company, title, location, resume).
  Status only. Fix anything else directly in the Sheet.
- **Delete** a row. Delete it in the Sheet.
- **localStorage offline mode** and the unsynced-row counter. The sheet is the
  single source of truth; Copilot has no second store to reconcile against.
- **Job-description parse-and-fill.** Copilot's `/api/analyze` already does this
  better, as the first step of the wizard.
- **Tracker's dashboard tiles and charts.** Copilot's own dashboard stays
  exactly as it is: KPI tiles, status tiles, applications per month, work
  arrangement, employment type, top locations.
- **The light/dark theme toggle.** Copilot has one theme.

## Anti-goals

What would make this a failure even if every task passed:

- The sheet gaining a second row shape, or any row losing data it had before.
  A status change must never blank a cell.
- A status change that appears to work in the UI but did not reach the sheet.
- Deleting the Job Tracker repo while `gas/Code.gs` — the Apps Script that *is*
  the backend for both apps — exists nowhere else.
- A resume that still fits one page only because a renderer silently dropped a
  role or a project.

## Constraints

| Constraint | Consequence |
| --- | --- |
| `upsertRows_` in `gas/Code.gs` **rewrites the entire sheet row** from `HEADERS`. | A partial `{id, status}` write would blank company, title, url and resume. The write path must supply every column. |
| The Apps Script deployment is pinned to a code *version*. | Any change to `Code.gs` is dead until you redeploy as a new version. Phase 1 is designed to need no `Code.gs` change at all. |
| `APPS_SCRIPT_URL` is an unauthenticated endpoint with full read/write. | It stays server-side. The browser never sees it; all sheet traffic goes through Pages Functions. |
| The Pages project sits behind **Cloudflare Access**, email-gated. | That is the access control for the new write endpoint. `POST /api/applications` therefore needs no token of its own, and must not grow one — a second mechanism would be a second thing to get wrong. It does still validate every field, because Access stops strangers, not mistakes. If Access is ever turned off, this endpoint becomes a public write to your sheet. |

### Prerequisite

`.dev.vars` is gitignored and not present in the checkout. Copy
`.dev.vars.example` to `.dev.vars` and fill in `MODEL_API_KEY` and
`APPS_SCRIPT_URL` before Phase 1 — most of the verification in Phases 1, 2 and 4
runs against the real sheet and cannot be done without it.
| Cloudflare Pages has no scheduler. | The 30-day rule runs client-side on dashboard load, as it did in Job Tracker. |
| `package.json` has empty `dependencies`, and Pages runs with **no build command** (jspdf and docx load from a CDN at runtime). | Cloudflare bundles `functions/` itself and resolves `node_modules` while doing it, so npm packages are fine **server-side**. A package the *browser* needs would have to come from a CDN or force a build step — so logic that wants a library is pushed into Functions. |
| The page must survive the sheet being edited by hand. | The write path re-reads the row immediately before writing rather than trusting what the browser loaded. |

## Approaches considered

### For the write path

**A. Resend the full row from the browser.** The page holds the row it fetched,
swaps `status`, and POSTs the whole object back. No `Code.gs` change.
*Trade-off:* the browser's copy can be minutes old, so a cell you edited in the
Sheet meanwhile gets overwritten.

**B. Add a `patch` action to `Code.gs`** that writes only named cells.
*Trade-off:* correct, but dead until you redeploy the Apps Script web app as a
new version — the exact failure the Job Tracker README warns about twice.

**C. No write path; edit status in the Sheet and hit refresh.** Cheapest.
*Dropped:* it is the thing being asked for.

**Chosen: A, refined.** The browser sends only `{ id, status }`. The **Pages
Function** re-reads the sheet, finds that row, merges the new status and
`statusUpdatedAt` onto the *fresh* values, and sends that complete row to
`upsert`. This keeps B's safety against hand-edits while needing no `Code.gs`
change and no redeploy. The round trip costs one extra Apps Script read, which
is irrelevant at 23 rows.

### For the resume format

The agreed reference is Harvard MCS. Its sample is an **undergraduate**
template: Education first, no Summary, prose instead of bullets, "Skills &
Interests" last. Applied literally to a Data Engineer with 2.5+ years it would
push Example above Northwind Analytics and dissolve the quantified bullets.

**Chosen:** adopt the rules that transfer, keep the layout that works.

| Harvard rule | Decision |
| --- | --- |
| Header is name + one contact line, **no tagline** | **Adopt.** Removes the role + skills line under the name. |
| "Use different verbs." | **Adopt** as a checked warning. |
| "Be consistent presenting data. Use either numerals or words but not both." | **Adopt** as a checked warning. |
| List skills explicitly; include posting keywords in context (ATS) | Already done by Agent B. |
| AI output is a suggested edit, never the primary author | Already enforced — `budget.js` re-pins factual fields from `profile.json`. |
| Education first, no Summary, Skills last | **Reject.** Student convention. |
| Prose instead of bullets | **Reject.** Loses the scannable left edge and the bolded metrics. |
| Two-line entries (org/location, then title/dates) | **Reject.** Costs ~5 lines against a deliberately full page. |
| Full month names | **Reject.** `Jan 2026 - Aug 2026` stays. |

Spacing, margins and type scale are explicitly out of scope — the current tight,
fully-filled page is correct and must not regress.

## Libraries

Nothing below gets hand-rolled if a maintained package does it. All MIT.

| Package | Version | Where | Replaces hand-written |
| --- | --- | --- | --- |
| `vitest` | 5.1.2 | `devDependencies` | The test runner, and — via `vi.stubGlobal` and `vi.fn()` — the fake Apps Script the handler tests need. |
| `compromise` | 14.21.0 | `devDependencies`, and `esm.sh` in the page | Verb lemmatisation and number tagging for the two Harvard writing checks. |

**Corrected after the deploy failed.** This section originally said npm packages
were "fine server-side" because "Cloudflare bundles `functions/` itself and
resolves `node_modules` while doing it". **That is wrong.** The build log reads:

```
No build command specified. Skipping build step.
Found Functions directory at /functions. Uploading.
  ✘ Could not resolve "date-fns"
  ✘ Could not resolve "compromise"
```

With no build command Pages never runs `npm install`, so `node_modules` does not
exist when it bundles. **An npm import anywhere under `functions/` or `src/` is
not a runtime risk — it fails the deploy.** The rule is therefore the opposite of
what this section first said:

- **Functions and `src/`**: relative imports only. No packages, ever, while the
  build command stays empty.
- **The browser**: packages load from `esm.sh`, as `resume-pdf.js` and
  `resume-docx.js` already did for jsPDF and docx.
- **Tests**: `devDependencies` freely — they never reach the deploy.

So `src/stale.js` does plain `Date` arithmetic, and the writing checks moved to
`public/writing.js` with `nlp` passed in: the page supplies the `esm.sh` copy,
vitest supplies the installed one, and both run the same code.

`date-fns` and `words-to-numbers` are both gone — the first because Pages cannot
resolve it, the second because `clj-fuzzy` stops the Workers runtime booting.

**How this got missed.** Phase 1 Task 1.1's deploy check ran `npx wrangler pages
dev` locally, where `node_modules` *does* exist, so it passed. Local `pages dev`
is not the deploy. The check that would have caught it is
`npx wrangler pages functions build` plus grepping the compiled Worker for the
package name — which is now Task 1.1's verification.

**The one thing not replaced by a package.** `public/locations.js` stays.
`us-state-codes` and `states-us` only map state names to codes; neither handles
`Remote - US`, `Somerville-MA`, or `Boston` → `MA`, which is the actual work.
Swapping in a library here would lose behaviour that is already in production,
so `public/location.js` builds on the module that exists rather than on a package
or on new parsing.

## Where new modules live

`wrangler.toml` sets `pages_build_output_dir = "public"`, so **only `public/` is
reachable from the browser**. `src/` is bundled into Functions and is not
served. Functions can import *up* into `public/` — `functions/api/tailor.js`
already does it with `profile.json` — so the only arrangement that gives one
copy of each module with no build step is: anything the browser needs lives in
`public/`, and Functions reach into it.

| Module | Home | Why |
| --- | --- | --- |
| `public/status.js` | `public/` | The dashboard renders statuses; Functions validate them. Both. |
| `public/location.js` | `public/` | `app.js` picks the contact line; it also imports `public/locations.js`, which is already there. |
| `src/stale.js` | `src/` | Server-only. Lets it use `date-fns` with no CDN import. |
| `src/writing.js` | `src/` | Server-only, called from `functions/api/tailor.js`. Keeps `compromise` out of the page. |

A second copy of any of these in the other directory is the exact drift this
project exists to end. One file, imported from both sides.

## Decisions taken

| Question | Decision |
| --- | --- |
| Dashboard | Copilot's stays as-is. Nothing added, nothing removed. |
| Editing | Status only. |
| Status vocabulary | `Applied` · `In Progress` · `Rejected` · `Accepted` · `No Reply` |
| 30-day rule | Kept. `Applied` / `In Progress` idle > 30 days becomes `No Reply`. Terminal statuses are never touched. `statusUpdatedAt` is **not** bumped by the sweep, so days-idle keeps reporting true age. |
| Resume header | Delete the role/skills line entirely. |
| Resume location | `Boston, MA` when the posting is in Massachusetts or remote-US; `United States` otherwise, including when the posting states no location. |
| Test runner | `vitest`. |
| Library policy | Use a maintained package wherever one does the job; see Libraries above. |

## What is left to the builder

- Exact CSS for the status `<select>`, as long as it reads as the existing pill
  and keeps the status label visible as text (never colour alone).
- Toast / inline-error wording on a failed write.
- Whether the 30-day sweep writes in one batched `upsert` or one call per row,
  as long as it is idempotent and silent when nothing is stale.

## Phases

Implement in order. Each phase is independently shippable and leaves the app
working.

| Phase | File | Outcome |
| --- | --- | --- |
| 1 | [phase-1-write-path.md](phase-1-write-path.md) | Test harness, status vocabulary, 30-day rule, `POST /api/applications`. No UI change. |
| 2 | [phase-2-status-editing.md](phase-2-status-editing.md) | The Status cell becomes a dropdown that persists. The sweep runs on load. |
| 3 | [phase-3-resume-format.md](phase-3-resume-format.md) | Tagline gone, location rule, Harvard bullet checks. |
| 4 | [phase-4-validation.md](phase-4-validation.md) | `Code.gs` moves here; Phases 1–3 cross-checked against the still-running Job Tracker; retirement checklist written. |

Job Tracker stays running through Phase 4 and is **not** retired by this work.
It is a second, independently written implementation of the same sheet
contract, which makes it the best available oracle: it reads every column
including the ones Copilot never writes, and it computes the 30-day rule itself.
Phase 4 uses that. Removing the repo afterwards is yours to do, against the
checklist Task 4.6 produces.

## How verification works

Every task carries a **Verify** block. The rule for each one:

1. **Write the test first and watch it fail** for the stated reason. A test that
   passes before the code exists is testing nothing.
2. Implement the smallest change that makes it pass.
3. Run `npm test` — the whole suite, not just the new file.
4. Only then move to the next task.

Pure logic (`public/status.js`, `src/stale.js`, `public/location.js`, `src/writing.js`)
is unit-tested. Request handlers are tested by calling their exported
`onRequest*` with a stub `env`, using Vitest's `vi.stubGlobal('fetch', …)` to
stand in for Apps Script. Rendering and browser behaviour are verified by a
stated manual check with an explicit expected observation, because this repo has
no browser-test harness and adding one is not in scope.
