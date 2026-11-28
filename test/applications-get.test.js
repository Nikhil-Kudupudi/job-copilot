import { afterEach, describe, expect, test, vi } from "vitest";
import { onRequestGet } from "../functions/api/applications.js";
import { ENV, actions, sheetRow, stubAppsScript } from "./apps-script.js";

afterEach(() => vi.unstubAllGlobals());

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

describe("GET /api/applications", () => {
  test("returns the rows and a count", async () => {
    stubAppsScript({ rows: [sheetRow(), sheetRow({ id: "row-2" })] });

    const body = await (await onRequestGet({ env: ENV })).json();

    expect(body.count).toBe(2);
    expect(body.rows).toHaveLength(2);
  });

  test("reports which rows have gone quiet", async () => {
    const fetchMock = stubAppsScript({
      rows: [
        sheetRow({ id: "stale-1", status: "Applied", statusUpdatedAt: daysAgo(40) }),
        sheetRow({ id: "fresh-1", status: "Rejected", statusUpdatedAt: daysAgo(400) })
      ]
    });

    const body = await (await onRequestGet({ env: ENV })).json();

    expect(body.stale).toEqual([{ id: "stale-1", from: "Applied", to: "No Reply" }]);
    // A GET that mutates is a trap. The browser decides whether to act on this.
    expect(actions(fetchMock)).toEqual(["list"]);
  });

  test("reports an empty stale list on the common path", async () => {
    stubAppsScript({ rows: [sheetRow({ statusUpdatedAt: daysAgo(3) })] });

    const body = await (await onRequestGet({ env: ENV })).json();

    expect(body.stale).toEqual([]);
  });

  test("500s when APPS_SCRIPT_URL is missing, without reaching the network", async () => {
    const fetchMock = stubAppsScript();

    const res = await onRequestGet({ env: {} });

    expect(res.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
