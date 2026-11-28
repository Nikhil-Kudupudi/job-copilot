/**
 * Tracker dashboard -- reads the Applications sheet and summarises it.
 *
 * Carried over from the JobFill extension tracker: the table, the search +
 * status filter, and CSV export. Added on top: KPI tiles, status tiles, a
 * per-month bar chart and ranked breakdowns of job type and location.
 *
 * Every chart here is a single series, so each uses one hue and no legend --
 * the heading names it. Status is the one multi-colour element and is rendered
 * as separate labelled tiles rather than a colour-coded series, because
 * Accepted (green) and Rejected (red) sit at CVD dE 4.1: colour alone cannot
 * separate them, so the label does the work and colour only reinforces. The
 * same reasoning is why the status dropdown shows its value as text.
 */

import { normaliseLocation } from "./locations.js";
import { classify, LABELS } from "./jobdims.js";
import { STATUSES } from "./status.js";
import { kpiCounts, statusCounts, statusOf } from "./metrics.js";

const $ = (id) => document.getElementById(id);

const STATUS_TONE = {
  Applied: "var(--status-applied)",
  "In Progress": "var(--status-inprogress)",
  Rejected: "var(--status-rejected)",
  Accepted: "var(--status-accepted)",
  "No Reply": "var(--status-noreply)"
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

let rows = [];
let stale = [];

/** Row ids with a write in flight, so one row cannot fire two at once. */
const inFlight = new Set();

init();

async function init() {
  try {
    const res = await fetch("./api/applications");
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
    rows = Array.isArray(data.rows) ? data.rows : [];
    stale = Array.isArray(data.stale) ? data.stale : [];
  } catch (err) {
    $("loading").classList.add("is-hidden");
    const box = $("error");
    box.textContent = `Could not load the sheet: ${err.message}`;
    box.classList.remove("is-hidden");
    return;
  }

  $("loading").classList.add("is-hidden");
  $("content").classList.remove("is-hidden");

  renderKpis();
  renderStatus();
  renderMonths();
  renderRanked("arrangement", countBy(rows, (r) => classify(r).arrangement));
  renderRanked("employment", countBy(rows, (r) => classify(r).employment));
  renderRanked("locations", countBy(rows, (r) => normaliseLocation(r.location).label));
  setupTable();

  sweepStale();
}

/* ------------------------------------------------------- status writing */

/**
 * The status cell. A select rather than a pill, styled to read as one.
 */
function statusSelect(row, status) {
  const options = STATUSES.map(
    (s) => `<option value="${esc(s)}"${s === status ? " selected" : ""}>${esc(s)}</option>`
  ).join("");
  return `<select class="status-select" data-id="${esc(row.id)}" aria-label="Status for ${esc(row.company || "this application")}">${options}</select>`;
}

/**
 * One delegated listener on the tbody, not one per row: the table re-renders
 * on every search keystroke, and per-row listeners would leak with it.
 */
function wireStatusEdits() {
  $("rows").addEventListener("change", (event) => {
    const select = event.target.closest(".status-select");
    if (select) changeStatus(select);
  });
}

async function changeStatus(select) {
  const id = select.dataset.id;
  const row = rows.find((r) => String(r.id) === id);

  // The sweep writes without going through this function, so a row can be
  // mid-write while its dropdown is still live. Say so rather than dropping
  // the change silently.
  if (inFlight.has(id)) {
    select.value = statusOf(row);
    showRowError(select, "Still syncing - try again in a moment.");
    return;
  }

  // Compare against the status AS WRITTEN, not the normalised one. A blank or
  // unrecognised cell displays as Applied, so comparing normalised values made
  // picking Applied a no-op -- leaving the only rows that need correcting the
  // only ones you could not correct.
  const previous = statusOf(row);
  const next = select.value;
  if (next === previous && next === text(row.status)) return;

  const cell = select.closest(".status-cell");
  inFlight.add(id);
  select.disabled = true;
  clearRowError(cell);

  try {
    const res = await fetch("./api/applications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status: next })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);

    // Re-render from what the server wrote, never from the optimistic guess:
    // the handler re-read the sheet, so its copy is the one that is true.
    Object.assign(row, data.row);
  } catch (err) {
    // The write may have committed and only the reply gone missing -- a dropped
    // connection after the upsert, or an expired Access session answering with
    // a login page. Rolling back and claiming "not saved" would be its own lie,
    // so re-read the sheet and show whatever it actually holds.
    await reconcile(select, row, `Could not confirm: ${err.message}`);
    return;
  } finally {
    inFlight.delete(id);
    select.disabled = false;
  }

  renderAll();
}

/**
 * Ask the sheet what it holds and show that, instead of guessing from a
 * request whose outcome we do not know.
 */
async function reconcile(select, row, message) {
  try {
    const res = await fetch("./api/applications");
    const data = await res.json();
    const fresh = (data.rows || []).find((r) => String(r.id) === String(row.id));
    if (fresh) Object.assign(row, fresh);
    renderAll();
    showRowError(select, `${message} - showing what the sheet holds.`);
  } catch {
    select.value = statusOf(row);
    showRowError(select, `${message} - reload to check.`);
  }
}

function showRowError(select, message) {
  const cell = select.closest(".status-cell");
  clearRowError(cell);
  cell.classList.add("is-failed");
  const note = document.createElement("span");
  note.className = "row-error";
  note.textContent = message;
  cell.append(note);
}

function clearRowError(cell) {
  cell.classList.remove("is-failed");
  cell.querySelector(".row-error")?.remove();
}

/** Every view that depends on status. renderMonths too: a row with no
 *  appliedDate dates off statusUpdatedAt, so a status change moves it. */
function renderAll() {
  renderKpis();
  renderStatus();
  renderMonths();
  renderRows();
  refreshFilterCounts();
}

/**
 * The 30-day rule. The server already decided which rows qualify (GET returns
 * `stale`), so this only writes and reports -- there is no second copy of the
 * rule in the browser, and date-fns never loads here.
 *
 * preserveTimestamp keeps each row's existing statusUpdatedAt: bumping it
 * would reset the idle clock and make a month-old application look fresh.
 */
async function sweepStale() {
  if (!stale.length) return;

  // Claim these rows for the duration: the sweep's POST makes two Apps Script
  // round trips, so it is in flight for seconds, and a dropdown change to the
  // same row in that window would race it.
  const ids = stale.map(({ id }) => String(id));
  for (const id of ids) inFlight.add(id);

  try {
    const res = await fetch("./api/applications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        updates: stale.map(({ id }) => ({ id, status: "No Reply", preserveTimestamp: true }))
      })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);

    for (const written of data.rows) {
      const row = rows.find((r) => String(r.id) === String(written.id));
      if (row) Object.assign(row, written);
    }

    const n = stale.length;
    const names = stale
      .map(({ id }) => rows.find((r) => String(r.id) === String(id))?.company)
      .filter(Boolean);
    note(`${n} application${n === 1 ? "" : "s"} idle over 30 days moved to No Reply${
      names.length ? ` (${names.join(", ")})` : ""
    }.`);

    renderAll();
  } catch (err) {
    // Not fatal: the rows you fetched are still worth showing.
    note(`Could not apply the 30-day rule: ${err.message} - reload to retry.`);
  } finally {
    for (const id of ids) inFlight.delete(id);
    stale = [];
  }
}

/** A quiet line under the table. The sweep must never be invisible. */
function note(text) {
  let host = $("sweep-note");
  if (!host) {
    host = document.createElement("p");
    host.id = "sweep-note";
    host.className = "sweep-note";
    // Above the KPI tiles, not under the table: the numbers it just changed
    // are at the top of the page.
    $("kpis").before(host);
  }
  host.textContent = text;
}

/* ------------------------------------------------------------- metrics */

function renderKpis() {
  const total = rows.length;
  const now = new Date();
  const thisMonth = rows.filter((r) => monthKey(appliedAt(r)) === monthKey(now)).length;

  // No Reply counts as closed out: it is the outcome of a month of silence,
  // not an application still in play. Counting it as open would make "Still
  // open" grow forever and leave the 30-day sweep unable to move the number.
  const { open, closed, answered } = kpiCounts(rows);

  const tiles = [
    { value: total, label: "Applications", note: total ? `since ${firstMonthLabel()}` : "" },
    { value: thisMonth, label: "This month", note: `${MONTHS[now.getMonth()]} ${now.getFullYear()}` },
    { value: open, label: "Still open", note: `${closed} closed out` },
    {
      value: total ? `${Math.round((answered / total) * 100)}%` : "--",
      label: "Response rate",
      note: `${answered} heard back`
    }
  ];

  $("kpis").innerHTML = tiles
    .map(
      (t) => `<div class="kpi">
        <div class="kpi-value">${esc(t.value)}</div>
        <div class="kpi-label">${esc(t.label)}</div>
        ${t.note ? `<div class="kpi-note">${esc(t.note)}</div>` : ""}
      </div>`
    )
    .join("");
}

function renderStatus() {
  const counts = statusCounts(rows);
  const total = rows.length || 1;
  const present = STATUSES.filter((s) => counts[s]);

  $("status-tiles").innerHTML = present
    .map((status) => {
      const n = counts[status];
      return `<div class="status-tile" style="--tone:${STATUS_TONE[status]}">
        <div class="n">${n}</div>
        <div class="s"><span class="dot"></span>${esc(status)}</div>
        <div class="pct">${Math.round((n / total) * 100)}% of all</div>
      </div>`;
    })
    .join("");
}

function renderMonths() {
  const dated = rows.map(appliedAt).filter(Boolean).sort((a, b) => a - b);
  const host = $("months");

  if (!dated.length) {
    host.innerHTML = `<p class="muted">No dated applications yet.</p>`;
    return;
  }

  // A continuous axis: months with zero applications still get a slot, or the
  // shape of the trend would lie.
  const keys = monthSpan(dated[0], dated[dated.length - 1]);
  const counts = countBy(rows, (r) => monthKey(appliedAt(r)));
  const peak = Math.max(...keys.map((k) => counts[k] || 0), 1);

  host.innerHTML = keys
    .map((key) => {
      const n = counts[key] || 0;
      const [year, month] = key.split("-");
      const pct = Math.round((n / peak) * 100);
      return `<div class="month" data-tip="${esc(`${MONTHS[+month - 1]} ${year}: ${n} application${n === 1 ? "" : "s"}`)}">
        <span class="n">${n || ""}</span>
        <span class="bar${n ? "" : " zero"}" style="height:${n ? Math.max(pct, 3) : 2}%"></span>
        <span class="m">${MONTHS[+month - 1]}</span>
        <span class="y">${year.slice(2)}</span>
      </div>`;
    })
    .join("");

  attachTips(host.querySelectorAll(".month"));
}

function renderRanked(id, counts) {
  const host = $(id);
  // Ranked by count, except "Not stated" always sinks to the bottom -- a gap in
  // the data should not outrank the categories the chart is actually about.
  const entries = Object.entries(counts).sort((a, b) => {
    const aUnknown = a[0] === LABELS.notStated;
    const bUnknown = b[0] === LABELS.notStated;
    if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
    return b[1] - a[1] || a[0].localeCompare(b[0]);
  });

  if (!entries.length) {
    host.innerHTML = `<p class="muted">Nothing to show yet.</p>`;
    return;
  }

  const top = entries.slice(0, 8);
  const rest = entries.slice(8);
  if (rest.length) {
    // A ninth hue is never generated -- the tail folds into one bucket.
    top.push([`Other (${rest.length})`, rest.reduce((sum, [, n]) => sum + n, 0)]);
  }

  const peak = Math.max(...top.map(([, n]) => n), 1);
  const total = rows.length || 1;

  host.innerHTML = top
    .map(
      ([key, n]) => `<div class="rank-row" data-tip="${esc(`${key}: ${n} of ${rows.length} (${Math.round((n / total) * 100)}%)`)}">
        <span class="k" title="${esc(key)}">${esc(key)}</span>
        <span class="track"><span class="fill" style="width:${Math.max((n / peak) * 100, 2)}%"></span></span>
        <span class="v">${n}</span>
      </div>`
    )
    .join("");

  attachTips(host.querySelectorAll(".rank-row"));
}

/* --------------------------------------------------------------- table */

function setupTable() {
  const select = $("status-filter");
  // Every status, always. Building from what is present meant a sheet with no
  // No Reply rows had no No Reply option -- and then the sweep moved rows into
  // it with no way to filter to them.
  for (const status of STATUSES) {
    const option = document.createElement("option");
    option.value = status;
    select.appendChild(option);
  }
  refreshFilterCounts();

  $("search").addEventListener("input", renderRows);

  select.addEventListener("change", renderRows);
  $("export").addEventListener("click", () => exportCsv(visibleRows()));
  wireStatusEdits();

  renderRows();
}

function visibleRows() {
  const term = $("search").value.trim().toLowerCase();
  const status = $("status-filter").value;

  return rows.filter((r) => {
    if (status && statusOf(r) !== status) return false;
    if (!term) return true;
    // The normalised label is included so searching for what the table
    // actually displays ("Massachusetts") matches rows written as "Boston".
    return [r.company, r.title, r.location, normaliseLocation(r.location).label, r.notes, r.platform]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(term);
  });
}

/** Option labels carry live counts, so they are rewritten after every write. */
function refreshFilterCounts() {
  const counts = statusCounts(rows);
  for (const option of $("status-filter").options) {
    if (!option.value) continue;
    option.textContent = `${option.value} (${counts[option.value] || 0})`;
  }
}

function renderRows() {
  const visible = visibleRows().sort((a, b) => (appliedAt(b) || 0) - (appliedAt(a) || 0));
  $("row-count").textContent = visible.length;
  $("no-match").classList.toggle("is-hidden", visible.length > 0);

  $("rows").innerHTML = visible
    .map((r) => {
      const status = statusOf(r);
      const fit = fitScore(r);
      const link = text(r.resume)
        ? `<a href="${esc(r.resume)}" target="_blank" rel="noreferrer">PDF</a>`
        : "&mdash;";
      const title = text(r.url)
        ? `<a href="${esc(r.url)}" target="_blank" rel="noreferrer">${esc(r.title || "View")}</a>`
        : esc(r.title || "&mdash;");

      return `<tr>
        <td class="company">${esc(r.company || "—")}</td>
        <td>${title}</td>
        <td>${esc(normaliseLocation(r.location).label)}</td>
        <td>${esc(typeLabel(r))}</td>
        <td class="numeric">${esc(shortDate(appliedAt(r)))}</td>
        <td><span class="status-cell" style="--tone:${STATUS_TONE[status]}">${statusSelect(r, status)}</span></td>
        <td class="numeric">${fit === null ? "&mdash;" : fit}</td>
        <td>${link}</td>
      </tr>`;
    })
    .join("");
}

function exportCsv(list) {
  const headers = ["Company", "Title", "Location", "Arrangement", "Employment", "Applied", "Status", "Fit", "Platform", "Job URL", "Resume", "Notes"];
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = list.map((r) => {
    const dims = classify(r);
    return [
      r.company, r.title, normaliseLocation(r.location).label,
      dims.arrangement, dims.employment, shortDate(appliedAt(r)),
      statusOf(r), fitScore(r) ?? "", r.platform, r.url, r.resume, r.notes
    ].map(cell).join(",");
  });

  const blob = new Blob([[headers.map(cell).join(","), ...lines].join("\r\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `applications-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ------------------------------------------------------------- helpers */

/** Both dimensions in one cell, dropping whichever is unknown. */
function typeLabel(row) {
  const { arrangement, employment } = classify(row);
  const parts = [employment, arrangement].filter((v) => v && v !== LABELS.notStated);
  return parts.length ? parts.join(" · ") : "—";
}

/** The Apply button writes "Fit 81/100 - rationale" into notes. */
function fitScore(row) {
  const match = String(row.notes ?? "").match(/Fit\s+(\d{1,3})\s*\/\s*100/i);
  return match ? Number(match[1]) : null;
}

function appliedAt(row) {
  const raw = text(row.appliedDate) || text(row.statusUpdatedAt);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function monthKey(date) {
  if (!date) return "";
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthSpan(from, to) {
  const keys = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));

  while (cursor <= end && keys.length < 60) {
    keys.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}

function firstMonthLabel() {
  const dated = rows.map(appliedAt).filter(Boolean).sort((a, b) => a - b);
  if (!dated.length) return "";
  return `${MONTHS[dated[0].getUTCMonth()]} ${dated[0].getUTCFullYear()}`;
}

function shortDate(date) {
  if (!date) return "—";
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${String(date.getUTCFullYear()).slice(2)}`;
}

function countBy(list, keyOf) {
  const out = {};
  for (const item of list) {
    const key = keyOf(item);
    if (!key) continue;
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

/** Hover layer: an HTML chart is interactive, so every mark gets a tooltip. */
function attachTips(nodes) {
  const tip = $("tip");

  for (const node of nodes) {
    node.addEventListener("mouseenter", () => {
      tip.textContent = node.dataset.tip || "";
      tip.classList.remove("is-hidden");
    });
    node.addEventListener("mousemove", (event) => {
      tip.style.left = `${Math.min(event.clientX + 12, window.innerWidth - 230)}px`;
      tip.style.top = `${event.clientY + 14}px`;
    });
    node.addEventListener("mouseleave", () => tip.classList.add("is-hidden"));
  }
}

function text(value) {
  return String(value ?? "").trim();
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}
