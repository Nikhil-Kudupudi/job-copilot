# SDD ledger — plan: specs/phase-1-write-path.md

Setup: branch feat/tracker-status-updates (in-place, not a worktree).
Ruling: branch in place rather than a git worktree — .dev.vars is gitignored and
node_modules lives here, so a worktree would start without either and the user
runs `npm run dev` from this path. Cost if wrong: main is one `git switch` away;
no isolation from the user's own edits in this folder.

Ruling: the .dev.vars APPS_SCRIPT_URL ended in `/execs`; corrected to `/exec`.
Cost if wrong: none — `/execs` 404s, and the corrected URL returns ok:true with
23 rows.

Finding (Phase 4 relevance): the DEPLOYED Apps Script HEADERS has no `skills`
entry. GET ?action=list returns exactly id, company, title, location, jobType,
experience, platform, url, resume, status, appliedDate, statusUpdatedAt, notes.
The repo copy at D:\git_repos\Job_tracker\gas\Code.gs DOES list `skills`, so the
deployed version is not that file. Consequence: upsertRows_ writes a full-width
row, so any sheet column outside the deployed HEADERS is already being blanked
on every write today — this is pre-existing, not introduced by Phase 1. No row
currently carries skills or arrangement data (0 of 23 each).

Pre-flight: shared interfaces are public/status.js (consumed by src/stale.js,
functions/api/applications.js, public/dashboard.js) and the stale shape
{id, from, to} (produced by src/stale.js, consumed by Task 1.3b and Phase 2).
No conflicts: both are defined in Task 1.2/1.3 before first consumption.
Task 1.1: complete (tests: npm test -> 1/1 pass)
Task 1.2: complete (commit aa98817, tests: npm test -> 31/31 pass)
Task 1.3: Ruling: the brief's verify step greps src/stale.js for `new Date(` and
expects no hit, but its own step 3 specifies the signature
`findStale(rows, now = new Date())`. The two contradict. Kept the signature --
the default parameter is the single clock entry point and is what makes the
function injectable -- and read the check as its evident intent: no hand-rolled
date arithmetic. Verified instead that src/stale.js contains no 86400000,
no 86_400_000 and no getTime(). Cost if wrong: a reviewer greps literally and
sees one deliberate, documented hit.
Task 1.3: complete (commit f96a962, tests: npm test -> 49/49 pass)
Task 1.3b: complete (commit 494dbd5, tests: npm test -> 53/53 pass)
Task 1.4: complete (commit 4400970, tests: npm test -> 75/75 pass)

Phase 1 live verification (real sheet, 23 rows):
  subject HarbourVest / Quantitative Investment Engineer
  - POST 200; status Applied -> In Progress in the sheet
  - statusUpdatedAt stamped; all 11 other columns byte-identical
  - legacy "Interview" 400; unknown id 404; caller statusUpdatedAt 400
  - none of the rejected calls wrote anything
  - row restored byte for byte afterwards
Deploy resolution (npx wrangler pages dev, workerd):
  GET /api/applications -> 200, 23 rows, stale: []
  POST with a legacy status -> 400 with the allowed list
  => date-fns resolves under Cloudflare's own bundler with an empty build command.
Note: curl on Windows POSTs to the /exec URL get HTTP 411 (Length Required) when
following the 302; node/undici fetch does not. The handler is unaffected -- this
only matters for hand-testing with curl, where ?action=list over GET works.

--- Phase 2 (specs/phase-2-status-editing.md) ---
Ruling: extracted statusOf / statusCounts / kpiCounts into public/metrics.js.
dashboard.js calls init() at import time and touches document, so none of its
arithmetic is reachable from a node test; adding jsdom to reach two pure
functions is a heavier dependency than a module boundary. Cost if wrong: one
more file in public/.
Ruling: the brief's Task 2.1 verify says `grep Interview|Offer public/dashboard.js`
must return nothing. It does -- but public/status.js still maps both forward,
which is intended and covered by its own tests.

Task 2.1-2.4: complete (commit bd82867, tests: npm test -> 91/91 pass)

Phase 2 live verification (browser pane, wrangler pages dev, real sheet):
  KPI tiles: Applications 23, This month 5, Still open 2 / "21 closed out",
    Response rate 0% / "0 heard back"  -- matches the spec's expected numbers
  Status tiles: Applied 2, Rejected 9, No Reply 12; no "Other" bucket
  Filter options built from STATUSES, zero-count statuses omitted
  Dropdown write (LightBox, Applied -> In Progress):
    - sheet status changed; statusUpdatedAt bumped
    - 0 of 13 other columns altered
    - tiles re-rendered live (Applied 2->1, In Progress 0->1)
  Failure path (POST rejected mid-flight):
    - select snapped back to In Progress
    - cell marked is-failed, inline "Not saved: network down"
    - select re-enabled, tiles unmoved, sheet unchanged
  30-day sweep (LightBox staged to Applied @ 40 days idle):
    - note read "1 application idle over 30 days moved to No Reply (LightBox)."
    - sheet status -> No Reply
    - statusUpdatedAt PRESERVED at 2026-10-19 (not bumped) -- proves
      preserveTimestamp survives browser -> Function -> Apps Script -> back
    - tiles moved to Still open 1 / "22 closed out": the sweep reduces the
      headline number, which is the point of No Reply counting as closed
    - second load: no note, stale [], no second write (idempotent)
  Sheet restored byte for byte afterwards (Applied, 2026-11-18T21:07:52.333Z).
