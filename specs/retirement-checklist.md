# Retiring the Job Tracker repo

Phases 1–4 are done and Job Tracker has been used as the oracle for them.
Nothing below needs a decision from anyone but you.

**Do the deploy step first.** Everything else is confirmation.

---

## 1. Deploy the Apps Script  ← only step still outstanding

`gas/Code.gs` lives in this repo now, with `arrangement` added and `skills`
kept. The deployed copy is still the old one.

1. Open the Sheet → **Extensions → Apps Script**.
2. Replace the contents with `gas/Code.gs` from this repo.
3. **Deploy → Manage deployments → ✏️ → Version: New version → Deploy.**
   Saving alone changes nothing; a deployment is pinned to a code version.

Then confirm, in this order:

- [ ] Job Tracker still loads all 23 rows after the redeploy. `headerIndex_`
      maps by name, so an added column is non-destructive — this proves it.
- [ ] Apply to something through Job Copilot. An `arrangement` column appears
      in the Sheet with a value in it. It has been sent since commit `fcb43bb`
      and dropped ever since; 0 of 23 rows carry one today.
- [ ] Change that row's status from the Tracker. `arrangement` survives.

> **If you ever edit `HEADERS` again: only ever add.** `upsertRows_` writes a
> full-width row, so a column in the sheet but not in `HEADERS` is blanked on
> every upsert, including every status change. Removing a name destroys that
> column's data.

---

## 2. Already verified — nothing to do

Recorded here so you can see what "validated" covered.

| Check | Result |
| --- | --- |
| Status set in Copilot, read in Job Tracker | Matches; **only** "Days idle" changed (23d → 0d, correct — a hand pick resets the clock) |
| Every other column after a status write | Byte-identical, 0 of 13 altered |
| 30-day rule: hand-computed vs Copilot vs Job Tracker | All three picked the same single row; the two that were too new or terminal were left alone |
| `statusUpdatedAt` after a sweep | Preserved — Job Tracker independently showed **40d** idle, not 0d |
| Sweep run twice | Second load wrote nothing and said nothing |
| Status set in Job Tracker, read in Copilot | Matches — the contract holds both ways |
| Rows created by Copilot, rendered in Job Tracker | All 10 render with company, title, location, experience, platform, URL and resume |
| Blank-status row | Displays as Applied, is **not** swept, and is correctable from the dropdown |
| Resume format | No tagline; `United States` on an Austin posting while Northwind Analytics and Example keep `Boston, MA`; one page at 100% fill |
| Test suite | 147 passing |

**Known gap, deliberate.** Job Tracker reads `jobType` only, so a Copilot row
shows its employment type there and the work arrangement is not visible in
Job Tracker. This is the exact drift that motivated consolidating. It is not
worth fixing in an app being retired.

---

## 3. Retire it

- [ ] `cd D:\git_repos\Job_tracker && git status` is clean.
- [ ] `git log origin/main..` is empty — nothing unpushed.
- [ ] **Archive on GitHub rather than delete.** Settings → General → Danger
      Zone → Archive. Archiving is reversible and keeps the history reachable;
      deletion is neither.
- [ ] Deleting the local folder is a separate call, and there is no hurry.

`D:\git_repos\Job_tracker\config.js` was created during validation so the app
could read your sheet. It is gitignored and holds your `/exec` URL — delete it
with the folder, or now.

---

## 4. What you are giving up

Every feature in Job Tracker's README, accounted for.

| Job Tracker feature | Disposition |
| --- | --- |
| Dashboard KPIs and charts | Replaced by Copilot's own dashboard |
| Table, search, status filter, CSV export | Carried — already present |
| Status dropdown | Carried |
| 30-day rule | Carried, including not bumping the idle clock |
| Inline edit of other cells | **Dropped** — fix in the Sheet, then Refresh |
| Add Job | **Dropped** — rows come from the Apply button |
| Delete row | **Dropped** — delete in the Sheet |
| Skills chips | **Dropped from the UI.** The column is preserved: it is in `HEADERS`, and `/api/applications` and `/api/apply` both carry it through |
| localStorage / offline / unsynced counter | **Dropped** — the sheet is the single source of truth |
| JD parse-and-fill | Replaced by `/api/analyze`, which also scores |
| Comboboxes for title/location/company | **Dropped** with Add Job |
| Light/dark theme toggle | **Dropped** — Copilot has one theme |
| Settings / Test connection diagnostics | **Dropped** — `APPS_SCRIPT_URL` is a server secret now, not a per-browser setting. The troubleshooting table moved into Copilot's README |
| `gas/Code.gs` | **Carried** — this is the one that mattered |

---

## 5. One thing left open

`preserveTimestamp` is accepted on any update to `/api/applications`, not just
the sweep, and is not validated. A hand-crafted POST could freeze a row's idle
clock on a normal status change. Nothing in the page sends it that way, and the
Pages project is behind Cloudflare Access, so it is not reachable in practice —
but if Access is ever turned off, that endpoint is a public write to your sheet.

Worth closing if you ever expose the site. Not worth closing today.
