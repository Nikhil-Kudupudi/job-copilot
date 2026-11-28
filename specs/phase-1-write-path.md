# Phase 1 — The write path

No visible change. At the end of this phase a `curl` can change an
application's status in the Google Sheet through Job Copilot, and the pure
logic the UI will need is written and tested.

Ship this phase on its own. The dashboard keeps rendering exactly as it does
today.

---

## Task 1.1 — Test harness and dependencies

**What it does.** Gives the repo a test runner and the three runtime packages
the later tasks lean on, and proves Cloudflare still deploys with a non-empty
`dependencies`.

**Process.**

1. Install:

   ```powershell
   npm install -D vitest@5.1.2
   ```

   ```powershell
   npm install date-fns@4.4.0 compromise@14.21.0 words-to-numbers@1.5.1
   ```

2. `package.json`: `"test": "vitest run"`, `"test:watch": "vitest"`.
3. Create `test/`. Write `test/smoke.test.js` that imports
   `differenceInCalendarDays` from `date-fns` and asserts a known two-day gap —
   a smoke test that proves both the runner **and** the dependency resolve.
4. Leave `wrangler` where it is. Leave the Pages build command **empty**; these
   are Functions dependencies, resolved by Cloudflare's own bundler, not by a
   build step.
5. jspdf and docx stay on their CDN. Do not npm-install them — that would
   require a browser build step the deploy does not have.

**End goal.** `npm test` runs. Every later task has somewhere to put its test
and a library to lean on.

**Verify.**

```powershell
npm test
```

Expect a pass and exit code 0. Before step 2, `npm test` must fail with the
default `Error: no test specified` — confirm that first.

Then the deploy check, which is the real point of this task — and which must
**not** be `wrangler pages dev`:

```powershell
npx wrangler pages functions build --outdir .wrangler/fnbuild
```

```powershell
Select-String -Path .wranglernbuild\*.js -Pattern "compromise|date-fns" -Quiet
```

The first must compile; the second must print `False`. Pages builds this repo
with **no build command**, so it never runs `npm install` and `node_modules` is
absent when it bundles `functions/`. `wrangler pages dev` resolves against your
local `node_modules` and will happily pass while the real deploy fails with
`Could not resolve "<package>"`. Only the compiled Worker tells the truth.

---

## Task 1.2 — `public/status.js`: one status vocabulary

**What it does.** Makes "what statuses exist" a single exported fact, and maps
the values already sitting in the sheet onto it.

**Process.**

1. Export `STATUSES = ['Applied', 'In Progress', 'Rejected', 'Accepted', 'No Reply']`
   in that order — it is the pipeline reading order and the dropdown order.
2. Export `TERMINAL = new Set(['Rejected', 'Accepted'])`.
3. Export `OPEN = new Set(['Applied', 'In Progress'])` — the two the 30-day
   rule may touch.
4. Export `normaliseStatus(value)`:
   - Trims and matches case-insensitively against `STATUSES`; returns the
     canonical spelling.
   - Maps Copilot's old vocabulary forward: `Interview` → `In Progress`,
     `Offer` → `Accepted`.
   - Anything unrecognised, empty or nullish → `'Applied'`.
5. Export `isValidStatus(value)` — strict, case-sensitive membership in
   `STATUSES`. This is what the API uses to reject bad input; `normaliseStatus`
   is what the *reader* uses to interpret existing rows.
6. Export `isKnownStatus(value)` — true when the trimmed, case-insensitive value
   matches a canonical status or a legacy alias (`Interview`, `Offer`); false
   for blank, null and anything unrecognised. The sweep uses this so it never
   acts on a row it had to guess about. Three predicates sounds like two too
   many, so keep the distinction in a comment: `isValidStatus` guards *writes*,
   `isKnownStatus` guards *inference*, `normaliseStatus` guards *display*.

**End goal.** No file outside `public/status.js` contains a hardcoded status
string. `functions/api/apply.js` imports `STATUSES[0]` instead of the literal
`'Applied'`.

**Verify.** `test/status.test.js`:

| Input | `normaliseStatus` | `isValidStatus` | `isKnownStatus` |
| --- | --- | --- | --- |
| `'Applied'` | `'Applied'` | `true` | `true` |
| `'  rejected '` | `'Rejected'` | `false` | `true` |
| `'Interview'` | `'In Progress'` | `false` | `true` |
| `'Offer'` | `'Accepted'` | `false` | `true` |
| `'No Reply'` | `'No Reply'` | `true` | `true` |
| `''` / `null` / `undefined` | `'Applied'` | `false` | **`false`** |
| `'Ghosted'` | `'Applied'` | `false` | **`false`** |

Plus: `STATUSES.length === 5`, and `TERMINAL` and `OPEN` are disjoint and
together cover 4 of the 5 (`No Reply` is in neither — it is an outcome the
sweep *writes*, never one it reconsiders).

Write these before `public/status.js` exists; the first run must fail with a module
resolution error.

---

## Task 1.3 — `src/stale.js`: the 30-day rule as a pure function

**What it does.** Decides which rows have gone quiet, without touching the
network, the clock or the DOM — so it can be tested exactly.

**Runs server-side.** This module is imported by `functions/api/applications.js`,
not by the browser, so it can use `date-fns` as a plain npm dependency. See the
Libraries section of the design doc.

**Process.**

1. Export `STALE_DAYS = 30`.
2. Use `date-fns` for all date work — `parseISO` to read the field, `isValid` to
   test it, `differenceInCalendarDays` to measure the gap. No `new Date(...)`
   arithmetic and no `86_400_000` anywhere in this file; that is the hand-rolled
   version the library exists to replace, and it is also where DST and
   timezone-suffix bugs live.
3. Export `findStale(rows, now = new Date())` returning
   `[{ id, from, to: 'No Reply' }]` for every row where **all** hold:
   - the row's status is a **recognised** open status — see step 3a
   - the row has a timestamp `isValid` accepts
   - `differenceInCalendarDays(now, timestamp) > STALE_DAYS`

3a. **Recognised, not normalised.** `normaliseStatus` returns `'Applied'` for a
   blank, null or unrecognised status, so filtering on its output would sweep a
   row whose status cell is empty or says `Ghosted` — writing `No Reply` over
   data nobody meant to classify. That is the same mistake step 4 avoids for
   undated rows. Use `normaliseStatus` only when the input matched something:
   add `isKnownStatus(value)` to `public/status.js`, true when the trimmed value
   matches a canonical status **or** a legacy alias (`Interview`, `Offer`),
   false for blank and junk. `findStale` requires `isKnownStatus(row.status)`
   before it considers the row at all.
4. Timestamp resolution, in order: `statusUpdatedAt`, then `appliedDate`. A row
   with neither is **never** stale — an undated row is missing data, not an old
   application, and flipping it would silently rewrite history.
5. A string `parseISO` cannot read is treated the same as a missing one.
6. `now` is a parameter, never read from the clock inside the comparison. This
   is the whole reason the function is testable.

**End goal.** The server can answer "what is stale?" with no hidden clock, and
the browser never has to.

**Verify.** `test/stale.test.js`, all with an injected `now`:

- `Applied`, 31 days idle → returned, `from: 'Applied'`, `to: 'No Reply'`.
- `Applied`, 29 days idle → not returned.
- `Applied`, exactly 30 days → not returned (the rule is *more than* 30).
- `In Progress`, 45 days → returned.
- `Rejected`, 400 days → not returned.
- `Accepted`, 400 days → not returned.
- `No Reply`, 400 days → not returned (no re-flip, no churn).
- `Interview`, 60 days → returned, because it normalises to `In Progress`.
- `statusUpdatedAt` present and recent, `appliedDate` ancient → not returned.
  `statusUpdatedAt` wins.
- No date fields at all → not returned.
- `statusUpdatedAt: 'not a date'`, no `appliedDate` → not returned.
- `status: ''`, 400 days idle → **not** returned. A blank status is unclassified
  data, not an old application.
- `status: null`, 400 days idle → not returned.
- `status: 'Ghosted'`, 400 days idle → not returned.
- `findStale([])` → `[]`.
- Calling `findStale` twice with the same arguments returns equal results and
  mutates nothing in `rows`.
- `grep -n "86400000\|86_400_000\|new Date(" src/stale.js` returns nothing — if
  it does, the date library is not doing the work.

---

## Task 1.3b — `GET /api/applications` reports what is stale

**What it does.** Makes the sweep a server-side answer instead of something the
browser has to work out.

**Process.**

1. In `onRequestGet`, after reading `rows`, call `findStale(rows)`.
2. Return `{ rows, count, stale }`. `stale` is `[]` on the common path.
3. Do not write anything here. A `GET` that mutates the sheet is a trap — the
   browser decides whether to act on `stale` by POSTing.

**End goal.** `date-fns` stays out of the browser bundle entirely, and Phase 2's
sweep becomes "POST what the server told you", not "compute, then POST".

**Verify.** Extend the handler test: a stub Apps Script returning one 40-day-old
`Applied` row and one fresh `Rejected` row produces `stale.length === 1` naming
the first row, and the sheet receives **only** the `list` call — no `upsert`.

---

## Task 1.4 — `POST /api/applications`

**What it does.** Accepts `{ id, status }` from the browser and writes that
status to the sheet without disturbing any other cell.

**Process.**

1. Add `onRequestPost` to the existing `functions/api/applications.js`, beside
   `onRequestGet`. Same file, same reason it is server-side: `APPS_SCRIPT_URL`
   never reaches the browser.
2. **No token of its own.** The Pages project is behind Cloudflare Access, which
   is the access control for this endpoint. Do not add a shared secret, a
   session cookie or a CSRF token — a second mechanism is a second thing to get
   wrong, and Access already gates the only page that calls this. Validation
   below is still mandatory: Access stops strangers, not mistakes.
3. Validate first, before any network call:
   - `env.APPS_SCRIPT_URL` present, else **500**.
   - body parses as JSON, else **400**.
   - `id` is a non-empty string, else **400**.
   - `isValidStatus(status)`, else **400** with a message naming the five
     allowed values.
4. **Re-read before write.** `POST { action: 'list' }` to Apps Script and find
   the row whose `id` matches. Not found → **404**. This is the step that makes
   a full-row rewrite safe: the row sent back is the sheet's current row, not
   the browser's possibly-stale copy.
5. Merge: `{ ...freshRow, status, statusUpdatedAt: <see below> }`.

   `statusUpdatedAt` is normally `new Date().toISOString()`. An update may carry
   `preserveTimestamp: true`, in which case the handler keeps
   `freshRow.statusUpdatedAt` unchanged. The 30-day sweep is the only caller
   that sets it (Phase 2 Task 2.4), because bumping the clock there would make a
   month-old application look fresh.

   **The caller sends a flag, never a timestamp.** The value always comes from
   the sheet row the server just read. A browser-supplied `statusUpdatedAt`
   would let the page write any date it liked and would reintroduce exactly the
   stale-copy trust this design removes. Reject a body containing a
   `statusUpdatedAt` key with **400**.
6. `POST { action: 'upsert', rows: [merged] }`.
7. Apps Script replying `ok: false`, or non-JSON, or a non-2xx → **502**, same
   shape `onRequestGet` already uses. Do not invent a success.
8. On success return `{ row: merged }` so the caller can re-render from the
   server's truth rather than its own optimistic guess.
9. Accept an array body — `{ updates: [{id, status}, ...] }` — handled as one
   `list` followed by one `upsert` carrying every merged row. Phase 2's sweep
   needs this, and doing it now avoids a second round of validation code.

**End goal.** A status change is one request, cannot blank a cell, and cannot
report success it did not achieve.

**Verify.** `test/applications-post.test.js`, importing `onRequestPost` and
calling it with a stub `env`. `env.APPS_SCRIPT_URL` is a sentinel string, and
the fake Apps Script is built with Vitest rather than by hand:
`vi.stubGlobal("fetch", vi.fn(...))`, scripted per call with `mockResolvedValueOnce`,
and asserted on with `expect(fetch).toHaveBeenCalledTimes(n)` and
`fetch.mock.calls`. `vi.unstubAllGlobals()` in `afterEach`. Do not write a
recording fake — `vi.fn()` already records.

| Case | Expect |
| --- | --- |
| Valid `{id, status: 'Rejected'}` for an existing row | 200; the fake received exactly one `list` then one `upsert` |
| …same case | the upserted row carries **every** key the listed row had — assert `company`, `title`, `url`, `resume`, `notes`, `appliedDate` are unchanged and non-empty |
| …same case | `status === 'Rejected'` and `statusUpdatedAt` is a fresh ISO string |
| `status: 'Interview'` | 400, no `upsert` sent |
| `status: 'rejected'` (lowercase) | 400, no `upsert` sent |
| missing `id` | 400, **no `list` sent either** |
| `id` that is not in the sheet | 404, no `upsert` sent |
| no `APPS_SCRIPT_URL` on `env` | 500, no fetch at all |
| body is not JSON | 400 |
| Apps Script returns `{ ok: false, error: 'locked' }` | 502, and the error text appears in the response |
| Apps Script returns HTML | 502, not a crash |
| `{ updates: [a, b] }`, both valid | 200; one `list`, one `upsert` carrying two rows |
| `{ updates: [valid, invalid] }` | 400; **nothing written** — all-or-nothing |
| `{ id, status, preserveTimestamp: true }` | 200; upserted row's `statusUpdatedAt` is byte-identical to the listed row's |
| `{ id, status }` on the same row | 200; `statusUpdatedAt` is a fresh ISO string, i.e. the flag is what makes the difference |
| `{ id, status, statusUpdatedAt: '2020-01-01' }` | 400; no `upsert` — the browser may not set the clock |

Put the `vi.fn()` setup in a small `test/apps-script.js` helper so Task 1.3b's
test and Phase 2 reuse it.

---

## Phase 1 done when

```powershell
npm test
```

passes with every test above, and this changes the real sheet:

```powershell
curl.exe -X POST http://localhost:8788/api/applications -H "content-type: application/json" -d '{\"id\":\"<a real id from your sheet>\",\"status\":\"In Progress\"}'
```

Confirm in the Google Sheet that the row's `status` changed, `statusUpdatedAt`
is today, and **company, title, url and resume are untouched**. That last check
is the one that matters — it is the anti-goal this phase exists to avoid.

Then put it back to whatever it was.
