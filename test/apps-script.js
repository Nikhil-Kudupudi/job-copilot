import { vi } from "vitest";

/**
 * A stand-in for the deployed Apps Script web app.
 *
 * Built from vi.fn() rather than hand-written, so recording comes for free:
 * assert with expect(fetch).toHaveBeenCalledTimes(n) and read fetch.mock.calls.
 * Call vi.unstubAllGlobals() in afterEach.
 */

export const ENV = { APPS_SCRIPT_URL: "https://script.example/macros/s/TEST/exec" };

/** One sheet row, fully populated, so a blanked column is visible in a diff. */
export const sheetRow = (overrides = {}) => ({
  id: "row-1",
  company: "Northwind Analytics",
  title: "Data Engineer",
  location: "Boston, MA",
  jobType: "Full-time",
  arrangement: "Hybrid",
  experience: "2+ years",
  skills: "Python, SQL",
  platform: "Greenhouse",
  url: "https://boards.greenhouse.io/x/jobs/1",
  resume: "https://job-copilot.pages.dev/resume/row-1",
  status: "Applied",
  appliedDate: "2026-11-01T10:00:00.000Z",
  statusUpdatedAt: "2026-11-01T10:00:00.000Z",
  notes: "Fit 81/100 - strong match",
  ...overrides
});

const ok = (body) =>
  Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(body)) });

/**
 * Installs the fake. `rows` is what the `list` action returns; `upsert`
 * answers ok unless `upsert` is overridden.
 */
export function stubAppsScript({ rows = [sheetRow()], upsert } = {}) {
  const fetchMock = vi.fn((_url, init) => {
    const body = JSON.parse(init.body);
    if (body.action === "list") return ok({ ok: true, rows });
    if (body.action === "upsert") {
      return upsert ? upsert(body) : ok({ ok: true, appended: 0, updated: body.rows.length });
    }
    return ok({ ok: false, error: `Unknown action: ${body.action}` });
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Every body the fake received, in order, parsed. */
export const bodies = (fetchMock) =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));

/** The actions the fake saw, in order -- e.g. ["list", "upsert"]. */
export const actions = (fetchMock) => bodies(fetchMock).map((b) => b.action);

/** The single row sent to `upsert`. Throws if there wasn't exactly one upsert. */
export function upsertedRow(fetchMock) {
  const sent = bodies(fetchMock).filter((b) => b.action === "upsert");
  if (sent.length !== 1) throw new Error(`expected 1 upsert, saw ${sent.length}`);
  if (sent[0].rows.length !== 1) throw new Error(`expected 1 row, saw ${sent[0].rows.length}`);
  return sent[0].rows[0];
}

/** Build a Request the handlers can read. */
export const post = (body) =>
  new Request("https://job-copilot.pages.dev/api/applications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
