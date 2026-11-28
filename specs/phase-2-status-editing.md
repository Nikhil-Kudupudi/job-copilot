# Phase 2 — Editable status on the Tracker page

The visible half. The Status column becomes a dropdown you can change, the
change reaches the sheet, and applications that have gone quiet for a month
roll over to **No Reply** on their own.

Depends on Phase 1.

---

## Task 2.1 — Adopt the five statuses in the dashboard

**What it does.** Replaces the dashboard's four-status vocabulary with the one
from `public/status.js`, so the tiles, filter and table all agree with what the
dropdown can write.

**Process.**

1. `public/dashboard.js` currently declares
   `STATUS_ORDER = ["Applied", "Interview", "Offer", "Rejected"]` and a
   `STATUS_TONE` map. Delete both and import `STATUSES` and `normaliseStatus`
   from `public/status.js`.
   It lives in `public/` precisely so this import works from the browser — see
   "Where new modules live" in the design doc. Functions import the same file
   via `../../public/status.js`. Never a second copy.
2. `statusOf(row)` becomes `normaliseStatus(row.status)`. The `"Other"` bucket
   disappears — `normaliseStatus` has no unmapped outputs.
3. Tones: `--status-interview` and `--status-offer` in `public/styles.css`
   become `--status-inprogress`, `--status-accepted`, `--status-noreply`.
   Reuse Job Tracker's palette: In Progress muted gold, Accepted muted green,
   Rejected muted red, No Reply muted grey, Applied plain ink.
4. The status filter `<select>` is built from `STATUSES`, in `STATUSES` order,
   not from whatever happens to be present.
5. **`renderKpis()` has to be rewritten, not left alone.** It currently reads
   `counts.Interview` and `counts.Offer`, which will be permanently zero, and
   defines `active = total - closed` where `closed` is only `Rejected`. With
   five statuses the arithmetic becomes:

   ```js
   const open     = (counts.Applied || 0) + (counts["In Progress"] || 0);
   const closed   = total - open;              // Rejected + Accepted + No Reply
   const answered = (counts["In Progress"] || 0) + (counts.Accepted || 0);
   ```

   **`No Reply` counts as closed out.** It is the outcome of a month of silence,
   not an application still in play. The alternative — counting it as open — makes
   "Still open" grow forever and means the sweep can never reduce the headline
   number, which defeats the point of having a sweep.
6. Update the tile notes to match: `${closed} closed out` is still right, and
   the response-rate note becomes `${answered} heard back`. "reached interview
   or offer" names statuses that no longer exist.

   This is the one piece of the dashboard that changes. It is not an exception
   to "the dashboard stays as-is" — it is what keeping it as-is *requires*, since
   leaving the code alone would quietly show wrong numbers.

**End goal.** One list of five statuses, defined once, rendered everywhere.

**Verify.**

- `test/dashboard-status.test.js`: import the module (or the helper it exports)
  and assert `statusOf({status: 'Interview'}) === 'In Progress'`,
  `statusOf({status: 'Offer'}) === 'Accepted'`, `statusOf({}) === 'Applied'`.
- `grep -rn "Interview\|Offer" public/ src/ functions/` returns nothing outside
  `public/status.js`'s mapping table.
- Manual: load `/dashboard.html`. The status tiles show the five names, the
  counts still sum to the total row count, and no tile reads `Other`.
- **KPI arithmetic**, checked against the screenshot numbers (23 rows: 2
  Applied, 0 In Progress, 9 Rejected, 0 Accepted, 12 No Reply): "Still open"
  reads **2**, the note reads **21 closed out**, response rate reads **0%**.
  Note that "counts sum to the total" passes under either reading of No Reply,
  so it is not a sufficient check on its own — assert the tile values.
- `grep -n "Interview\|Offer" public/dashboard.js` returns nothing. If
  `renderKpis` still mentions either, the tiles are reading fields that are
  always zero and will silently show `0%` forever.
- **Contrast check.** Accepted (green) and Rejected (red) sit at a CVD ΔE a
  deuteranope cannot separate — this is why the README says status is tiles, not
  a pie. Confirm every tile and every table pill still shows its status **as
  text**, so colour is never the only carrier.

---

## Task 2.2 — The Status cell becomes a dropdown

**What it does.** Turns the read-only pill in each table row into a control.

**Process.**

1. In `renderRows()` in `public/dashboard.js`, replace the
   `<span class="pill">` with a `<select class="pill-select" data-id="…">`
   holding the five options, the current one selected.
2. Keep the pill's look: the tone variable drives the border/dot, the label
   stays as readable text. No native select arrow stealing the row's width.
3. One delegated `change` listener on `<tbody>`, not one per row — the table
   re-renders on every search keystroke.
4. Changing the filter or the search box must not lose a dropdown mid-change.
   Re-render is fine; the control is not stateful between renders.

**End goal.** Every row offers the five statuses and reports which one you
picked.

**Verify.**

- Manual: load `/dashboard.html` with rows present. Each row's Status cell is a
  dropdown with exactly five options in pipeline order, opening on the row's
  current value.
- Manual: type in the search box. Dropdowns survive the re-render and still show
  the right value per row.
- Manual: a row whose sheet value is the legacy `Interview` opens on
  **In Progress**.

---

## Task 2.3 — Persist the change

**What it does.** Wires the dropdown to `POST /api/applications`, with honest
failure.

**Process.**

1. On `change`: disable that one select, POST `{ id, status }`.
2. On success, replace the local row object with the `row` the server returned
   and re-render. The server's copy is the truth; the browser's was a guess.
3. On failure, **revert the select to its previous value** and show the error.
   A dropdown that stays on `Rejected` after a failed write is the anti-goal:
   it tells you the sheet says something it does not.
4. Re-render the KPI tiles, status tiles and the per-month chart after a
   successful change, since the counts moved.
5. Never fire two writes for the same row at once — ignore `change` while that
   row's request is in flight.

**End goal.** What the page shows and what the sheet holds cannot disagree.

**Verify.**

- Manual, happy path: change a row to **Rejected**. The pill tone changes, the
  Rejected tile count goes up by one, the Applied count goes down by one. Open
  the Google Sheet: that row says `Rejected`, `statusUpdatedAt` is today, and
  company / title / url / resume are unchanged.
- Manual, failure path: stop `wrangler` (or block the request in devtools),
  change a status. The select **snaps back** to its old value and an error is
  visible. The tiles do not move.
- Manual, reload: after a successful change, hard-reload the page. The new
  status is still there — proving it came from the sheet, not from page state.

---

## Task 2.4 — The 30-day sweep

**What it does.** On dashboard load, flips applications that have sat at
Applied or In Progress for more than 30 days to **No Reply**.

**Process.**

1. The initial `GET /api/applications` already returns `stale` (Phase 1 Task
   1.3b). Read it. **Do not import `src/stale.js` into the browser** — the
   server owns this decision, and keeping it there is what keeps `date-fns` out
   of the page.
2. `stale` empty → do nothing at all. No request, no toast, no flicker. This is
   the common case and it must be silent.
3. Non-empty → one `POST /api/applications` with
   `{ updates: [{ id, status: 'No Reply', preserveTimestamp: true }, …] }`,
   then re-render from the returned rows.
4. Say what happened, quietly: "3 applications idle over 30 days moved to No
   Reply." The rule must never be invisible — you should not discover your
   pipeline changed by noticing a number moved.
5. **Do not bump `statusUpdatedAt` for swept rows.** That is what
   `preserveTimestamp: true` is for — the server keeps the value it just read
   from the sheet. The browser never sends a timestamp; Phase 1's handler
   rejects a body that tries to. This is the one place the two write paths
   differ: bumping the clock would reset the idle count and make a month-old
   application look fresh. Picking **No Reply** by hand from the dropdown
   *does* bump it, correctly — that is a decision you just made, not an
   observation about silence.
6. A failed sweep is not fatal — log it, render the rows you fetched, carry on.

**End goal.** The pipeline tells the truth about what has gone quiet, without
you maintaining it.

**Verify.**

- Phase 1's `test/stale.test.js` and the Task 1.3b handler test already cover
  the decision logic; this task adds no new pure logic to test.
- `grep -n "stale" public/dashboard.js` shows it only *reading* the field from
  the response — no import of `src/stale.js`, no date arithmetic.
- The `preserveTimestamp` cases in `test/applications-post.test.js` (Phase 1
  Task 1.4) cover the timestamp behaviour.
- Manual: in the Sheet, set one row to `Applied` with `statusUpdatedAt` 40 days
  ago. Load the dashboard. That row reads **No Reply**, the message names one
  application, and the sheet's `statusUpdatedAt` is **still 40 days ago**.
- Manual: reload immediately. No second message, no second write — the row is
  now `No Reply`, which the rule never touches.
- Manual: set a row to `Rejected` with `statusUpdatedAt` 400 days ago. Reload.
  It is still `Rejected`.

---

## Phase 2 done when

`npm test` passes, and on a real sheet you can change a status, reload, and see
it stick — while the row's other columns and the 30-day clock are provably
untouched.

At this point Job Tracker has nothing you still need day to day — but leave it
running. Phase 4 uses it to check this phase's work.
