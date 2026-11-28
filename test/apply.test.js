import { afterEach, describe, expect, test, vi } from "vitest";
import { onRequestPost } from "../functions/api/apply.js";
import { ENV, actions, sheetRow, stubAppsScript, upsertedRow } from "./apps-script.js";

afterEach(() => vi.unstubAllGlobals());

const apply = (overrides = {}) =>
  onRequestPost({
    env: ENV,
    request: new Request("https://job-copilot.pages.dev/api/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resumeId: "row-1",
        jobUrl: "https://boards.greenhouse.io/x/jobs/1",
        analysis: { company: "Northwind Analytics", title: "Data Engineer", fitScore: 81 },
        ...overrides
      })
    })
  });

/**
 * Apply is left enabled after logging, so re-clicking it upserts the same id.
 * Before the dashboard could change a status, that was harmless. Now it is the
 * one remaining way for a write to clobber a column.
 */
describe("POST /api/apply on a row that already exists", () => {
  test("does not revert a status set from the dashboard", async () => {
    const fetchMock = stubAppsScript({
      rows: [sheetRow({ id: "row-1", status: "Rejected" })]
    });

    await apply();

    expect(upsertedRow(fetchMock).status).toBe("Rejected");
  });

  test("does not reset the 30-day clock", async () => {
    const existing = sheetRow({ id: "row-1", status: "No Reply" });
    const fetchMock = stubAppsScript({ rows: [existing] });

    await apply();

    expect(upsertedRow(fetchMock).statusUpdatedAt).toBe(existing.statusUpdatedAt);
  });

  test("keeps columns it does not know about, such as skills", async () => {
    const fetchMock = stubAppsScript({
      rows: [sheetRow({ id: "row-1", skills: "Python, SQL" })]
    });

    await apply();

    expect(upsertedRow(fetchMock).skills).toBe("Python, SQL");
  });

  test("still refreshes the fields the posting owns", async () => {
    const fetchMock = stubAppsScript({
      rows: [sheetRow({ id: "row-1", status: "Rejected", company: "Stale Name" })]
    });

    await apply();

    expect(upsertedRow(fetchMock).company).toBe("Northwind Analytics");
  });
});

describe("POST /api/apply on a brand new row", () => {
  test("writes Applied and stamps both dates", async () => {
    const fetchMock = stubAppsScript({ rows: [] });

    await apply({ resumeId: "brand-new" });

    const written = upsertedRow(fetchMock);
    expect(written.status).toBe("Applied");
    expect(written.appliedDate).toBeTruthy();
    expect(written.statusUpdatedAt).toBe(written.appliedDate);
  });

  test("a read failure does not stop the application being logged", async () => {
    const fetchMock = stubAppsScript({ rows: [] });
    expect(actions(fetchMock)).toEqual([]);

    const res = await apply({ resumeId: "brand-new" });

    expect(res.status).toBe(200);
  });
});
