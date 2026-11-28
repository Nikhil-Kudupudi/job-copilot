# Phase 4 — Validate against Job Tracker

Phases 1–3 are checked by their own tests. This phase checks them against a
second, independent implementation of the same contract: the Job Tracker app,
still running, still pointed at the same sheet.

That is worth more than another test file. Job Tracker was written without
reference to any of this, it reads every column including the ones Copilot
never writes, and it computes the 30-day rule itself. If the two agree on the
same sheet, the contract holds. If they disagree, one of them is wrong and the
disagreement says where.

**The repo is not retired here.** Task 4.6 produces the checklist for doing that
afterwards.

---

## Task 4.1 — Bring `gas/Code.gs` across and add `arrangement`

**What it does.** Gives the Apps Script a home in the repo that will survive,
and lands the column Copilot has been sending into the void.

**Why it still belongs in this phase.** `gas/Code.gs` exists only in
`D:\git_repos\Job_tracker`. It is the backend for *both* apps. It also has to
change for `arrangement`, and a change to the shared backend is exactly the kind
of thing the cross-check in Task 4.3 exists to catch.

**Process.**

1. Copy `gas/Code.gs` here unchanged, as its own commit. An unmodified copy is
   the thing you can always fall back to.
2. As a second commit, add `'arrangement'` to `HEADERS` — **purely additively**:

   ```js
   var HEADERS = ['id', 'company', 'title', 'location', 'jobType', 'arrangement',
                  'experience', 'skills', 'platform', 'url', 'resume', 'status',
                  'appliedDate', 'statusUpdatedAt', 'notes'];
   ```

   > **`skills` must stay in this array.** Job Copilot's own README prints a
   > suggested `HEADERS` that omits it. That array is wrong and must not be
   > copied. `upsertRows_` builds `new Array(width).fill('')` and writes only
   > the indices named in `HEADERS`, so a `HEADERS` without `skills` leaves the
   > column standing and overwrites it with `''` on **every** upsert, including
   > every status change from the dashboard. `readRows_` stops returning it too,
   > so Phase 1's re-read-and-merge cannot recover it. Job Tracker writes real
   > data there. Copilot never writes it, but it must never destroy it.
   >
   > Task 4.6 includes correcting the array printed in the README.

3. Do **not** add a `patch` action. Phase 1 deliberately needs no script change
   beyond this one, and every change here costs a redeploy.
4. Deploy: Apps Script editor → paste → **Manage deployments → ✏️ → Version:
   New version → Deploy**. Editing without a new version does nothing to the
   live URL; the Job Tracker README names this as the most common failure.

**End goal.** One Apps Script, in version control, serving both apps, with
`arrangement` landing.

**Verify.**

- `git log` shows the verbatim copy as its own commit, before any edit.
- `diff` that first committed copy against
  `D:\git_repos\Job_tracker\gas\Code.gs` — identical.
- **Job Tracker still works after the redeploy.** Open it, hit **Refresh**, and
  confirm every row still loads with its skills chips intact. `headerIndex_`
  maps by name, so an added column is non-destructive — this check proves it.
- Apply to something through Copilot; an `arrangement` column appears in the
  sheet with a value in it.

---

## Task 4.2 — Cross-check a status write

**What it does.** Confirms that a status Copilot wrote is the status Job Tracker
reads, and that nothing else moved.

**Process.** For one row, with both apps open:

1. Note the row's full contents in Job Tracker first — company, title, location,
   jobType, experience, **skills**, platform, url, resume, notes.
2. Change its status in Copilot's dashboard.
3. Hit **Refresh** in Job Tracker.

**End goal.** Two independent readers agree about one row.

**Verify.**

- Job Tracker shows the new status, in its own badge, spelled identically.
- **Every other field is byte-identical to step 1.** Skills chips especially —
  Job Tracker renders them, so a blanked `skills` column is visible at a glance
  here in a way it is not in the sheet.
- Job Tracker's **Days idle** for that row has reset to 0, because a manual
  status change bumps `statusUpdatedAt`. If it did not reset, Phase 1's
  timestamp handling is wrong.
- Repeat once on a row with a non-empty `skills` cell and once on a row created
  by Copilot's Apply button. Rows from the two sources have different shapes and
  both have to survive.

---

## Task 4.3 — Cross-check the 30-day rule

**What it does.** Runs two independent implementations of the same rule against
the same data and compares their answers.

**Why this is the valuable one.** Job Tracker's `applyStaleRule()` and Copilot's
`findStale()` were written separately from the same description. Agreement is
real evidence. Disagreement localises a bug to one of them before it touches
live data.

**Process.**

1. **Before either app runs the sweep**, read the sheet and write down by hand
   which rows you expect to flip: status `Applied` or `In Progress`, idle more
   than 30 days.
2. Open Copilot's dashboard. Record which rows its message names.
3. Compare against your hand list.
4. Then open Job Tracker and let its own rule run. It should find **nothing
   left to do** — Copilot already swept them.

**End goal.** Both implementations, and a human reading the sheet, pick the same
rows.

**Verify.**

- Copilot's list equals the hand-made list exactly. A row in one and not the
  other is a bug — find out which side before going further.
- Job Tracker finds nothing to flip afterwards, and its sync pill does not
  report unsynced rows.
- **`Days idle` in Job Tracker still shows the true age** of every swept row
  (40 days, not 0). This is the single most likely thing to be wrong, and this
  is the only place it is visible: it proves `preserveTimestamp` worked end to
  end, through the browser, the Function, Apps Script and back.
- A row with a blank or unrecognised status and an old date was **not** touched
  by either app.

---

## Task 4.4 — Confirm Copilot writes nothing Job Tracker cannot read

**What it does.** Checks the write path in the other direction: a row Copilot
creates has to be a legal Job Tracker row.

**Process.** Apply to a real posting through Copilot, then open Job Tracker.

**End goal.** The row is not a special case anyone has to know about.

**Verify.**

- The row appears in Job Tracker's table with company, title, location,
  experience, platform, url and resume populated.
- Its status badge reads **Applied**.
- Its job type renders sensibly despite the `jobType` / `arrangement` split —
  this is the drift the design doc cites as the reason for consolidating, so
  note exactly what Job Tracker shows. It reads `jobType` only; Copilot now puts
  employment type there and work arrangement in `arrangement`. Expect Job
  Tracker to show the employment type. **Record this rather than fixing it** —
  Job Tracker is being retired and must not be changed to accommodate Copilot.
- Change that row's status in Job Tracker, refresh Copilot's dashboard, and
  confirm Copilot shows the change. The contract has to hold both ways while
  both apps are live.

---

## Task 4.5 — Phase 3 acceptance

**What it does.** The resume work has no second implementation to check against,
so it gets an explicit acceptance pass instead.

**Process.** Generate three resumes: an in-state posting, an out-of-state
posting, and one that states no location.

**End goal.** The format decisions are visible on real output, not just in
tests.

**Verify.** For each, in the PDF **and** the .docx **and** the preview:

- No role/skills line under the name.
- Contact line reads `Boston, MA` for the MA posting, `United States` for the
  other two.
- Each role's own location is unchanged — Northwind Analytics still says Boston, MA.
- Still exactly one page.
- Fill percentage is **at least** what it was before Phase 3. Two lines were
  reclaimed; they should have gone to content.
- Any writing warnings that fired are sensible. If a warning fires on all three
  resumes, the check is too loud — tune it, because a warning that always fires
  is one nobody reads.

---

## Task 4.6 — Write the retirement checklist

**What it does.** Leaves you a short, checkable list for removing the Job
Tracker repo yourself, once this phase has passed.

**Process.**

1. Fold into Copilot's README, in its own voice — not appended verbatim:
   - Apps Script deployment: *Execute as: Me*, *Who has access: Anyone*, the
     new-version requirement, and the incognito test for whether the deployment
     is genuinely public.
   - The troubleshooting table: `403 Forbidden`, "worked then stopped after
     editing the script", `Unknown action: ping`.
   - The security note: the `/exec` URL is unauthenticated with full read/write
     on the sheet; treat it like a password, rotate by redeploying.
   - The status vocabulary, the 30-day rule, and why `statusUpdatedAt` is
     deliberately not bumped by the sweep.
   - A **Status** section: the dropdown, what a failed write looks like, and
     that only status is editable — everything else is fixed in the Sheet.
   - **Correct the `HEADERS` array printed in the README** to the one in Task
     4.1. It is currently missing `skills`.
2. Do **not** carry across: the localStorage mode, `config.js`, the JSONP
   fallback, the AI parse proxy, the theme toggle, or GitHub Pages.
3. Add `specs/retirement-checklist.md`, short enough to act on in one sitting:
   - Every task in this phase passed.
   - `gas/Code.gs` is committed here and matches what is deployed.
   - Copilot's README answers: how do I deploy the Apps Script; what do I do
     when `/exec` returns 403; why did my script edit not take effect; what
     statuses exist; what happens after 30 days; how do I change a status; how
     do I fix a wrong company name.
   - `git status` in `D:\git_repos\Job_tracker` is clean and
     `git log origin/main..` is empty.
   - **Archive on GitHub rather than delete** — archiving is reversible and
     keeps the history reachable. Deleting the local folder is a separate call.
4. Include the parity table, so nothing disappears unnoticed:

| Job Tracker feature | Disposition |
| --- | --- |
| Dashboard KPIs and charts | Replaced by Copilot's own dashboard |
| Table, search, status filter, CSV export | Carried (already present) |
| Status dropdown | Carried (Phase 2) |
| 30-day rule | Carried (Phase 2) |
| Inline edit of other cells | Dropped — edit in the Sheet |
| Add Job | Dropped — rows come from Apply |
| Delete row | Dropped — delete in the Sheet |
| Skills chips | Dropped from the UI; the **column is preserved** (Task 4.1) |
| localStorage / offline / unsynced counter | Dropped — the sheet is the source of truth |
| JD parse-and-fill | Replaced by `/api/analyze` |
| Comboboxes for title/location/company | Dropped with Add Job |
| Theme toggle | Dropped |
| Settings / Test connection diagnostics | Dropped — `APPS_SCRIPT_URL` is a server secret, not a user setting |
| `gas/Code.gs` | Carried (Task 4.1) |

**End goal.** Retiring the repo is a checklist you run, not a judgement call you
make under uncertainty.

**Verify.** Every heading in the Job Tracker README's "How it behaves" section
appears somewhere in the parity table. Walk them one by one.

---

## Phase 4 done when

Both apps agree about the same sheet — the same statuses, the same stale rows,
the same idle counts — and no column lost data in the process.

Keeping Job Tracker running costs nothing. Retire it when the checklist is
green, not before.
