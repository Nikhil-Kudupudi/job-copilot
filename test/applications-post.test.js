import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { onRequestPost } from "../functions/api/applications.js";
import {
  ENV,
  actions,
  bodies,
  post,
  sheetRow,
  stubAppsScript,
  upsertedRow
} from "./apps-script.js";

afterEach(() => vi.unstubAllGlobals());

const call = (body, env = ENV) => onRequestPost({ request: post(body), env });

describe("POST /api/applications -- the happy path", () => {
  let fetchMock;
  beforeEach(() => {
    fetchMock = stubAppsScript();
  });

  test("reads the sheet, then writes it back, in that order", async () => {
    const res = await call({ id: "row-1", status: "Rejected" });

    expect(res.status).toBe(200);
    expect(actions(fetchMock)).toEqual(["list", "upsert"]);
  });

  test("carries every column of the listed row through untouched", async () => {
    const listed = sheetRow();
    await call({ id: "row-1", status: "Rejected" });

    const written = upsertedRow(fetchMock);
    for (const key of Object.keys(listed)) {
      if (key === "status" || key === "statusUpdatedAt") continue;
      expect(written[key], `${key} was altered`).toBe(listed[key]);
    }
    // The ones that matter most, named explicitly: a blanked resume link or
    // skills cell is the anti-goal this endpoint exists to avoid.
    expect(written.company).toBe("Northwind Analytics");
    expect(written.resume).toBeTruthy();
    expect(written.skills).toBe("Python, SQL");
    expect(written.notes).toBeTruthy();
  });

  test("sets the new status and stamps statusUpdatedAt", async () => {
    const before = Date.now();
    await call({ id: "row-1", status: "Rejected" });

    const written = upsertedRow(fetchMock);
    expect(written.status).toBe("Rejected");
    expect(Date.parse(written.statusUpdatedAt)).toBeGreaterThanOrEqual(before);
  });

  test("returns the row it wrote, so the caller renders the server's truth", async () => {
    const body = await (await call({ id: "row-1", status: "Accepted" })).json();

    expect(body.row.status).toBe("Accepted");
    expect(body.row.company).toBe("Northwind Analytics");
  });
});

describe("POST /api/applications -- the timestamp contract", () => {
  test("preserveTimestamp keeps the sheet's own value byte for byte", async () => {
    const fetchMock = stubAppsScript();

    await call({ id: "row-1", status: "No Reply", preserveTimestamp: true });

    expect(upsertedRow(fetchMock).statusUpdatedAt).toBe(sheetRow().statusUpdatedAt);
  });

  test("without the flag the same row gets a fresh stamp", async () => {
    const fetchMock = stubAppsScript();

    await call({ id: "row-1", status: "No Reply" });

    expect(upsertedRow(fetchMock).statusUpdatedAt).not.toBe(sheetRow().statusUpdatedAt);
  });

  test("rejects a caller-supplied statusUpdatedAt -- the browser may not set the clock", async () => {
    const fetchMock = stubAppsScript();

    const res = await call({ id: "row-1", status: "Rejected", statusUpdatedAt: "2020-01-01" });

    expect(res.status).toBe(400);
    expect(actions(fetchMock)).not.toContain("upsert");
  });
});

describe("POST /api/applications -- validation", () => {
  test.each(["Interview", "Offer", "rejected", "Ghosted", "", null])(
    "rejects the status %p without writing",
    async (status) => {
      const fetchMock = stubAppsScript();

      const res = await call({ id: "row-1", status });

      expect(res.status).toBe(400);
      expect(actions(fetchMock)).not.toContain("upsert");
    }
  );

  test("rejects a missing id without even reading the sheet", async () => {
    const fetchMock = stubAppsScript();

    const res = await call({ status: "Rejected" });

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("404s an id that is not in the sheet, without writing", async () => {
    const fetchMock = stubAppsScript();

    const res = await call({ id: "no-such-row", status: "Rejected" });

    expect(res.status).toBe(404);
    expect(actions(fetchMock)).toEqual(["list"]);
  });

  test("500s with no APPS_SCRIPT_URL, without touching the network", async () => {
    const fetchMock = stubAppsScript();

    const res = await call({ id: "row-1", status: "Rejected" }, {});

    expect(res.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("400s on a body that is not JSON", async () => {
    stubAppsScript();

    expect((await call("not json at all")).status).toBe(400);
  });
});

describe("POST /api/applications -- when Apps Script misbehaves", () => {
  test("502s and surfaces the error text when it replies ok:false", async () => {
    stubAppsScript({
      upsert: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ ok: false, error: "locked" }))
        })
    });

    const res = await call({ id: "row-1", status: "Rejected" });
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(JSON.stringify(body)).toContain("locked");
  });

  test("502s rather than crashing when it replies with HTML", async () => {
    stubAppsScript({
      upsert: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve("<!doctype html><title>Sign in</title>")
        })
    });

    expect((await call({ id: "row-1", status: "Rejected" })).status).toBe(502);
  });
});

describe("POST /api/applications -- batch updates", () => {
  test("two valid updates become one list and one upsert of two rows", async () => {
    const fetchMock = stubAppsScript({
      rows: [sheetRow(), sheetRow({ id: "row-2", company: "KFin" })]
    });

    const res = await call({
      updates: [
        { id: "row-1", status: "No Reply", preserveTimestamp: true },
        { id: "row-2", status: "No Reply", preserveTimestamp: true }
      ]
    });

    expect(res.status).toBe(200);
    expect(actions(fetchMock)).toEqual(["list", "upsert"]);
    const sent = bodies(fetchMock).find((b) => b.action === "upsert");
    expect(sent.rows).toHaveLength(2);
    expect(sent.rows.map((r) => r.company)).toEqual(["Northwind Analytics", "KFin"]);
  });

  test("one invalid update rejects the whole batch -- all or nothing", async () => {
    const fetchMock = stubAppsScript({
      rows: [sheetRow(), sheetRow({ id: "row-2" })]
    });

    const res = await call({
      updates: [
        { id: "row-1", status: "Rejected" },
        { id: "row-2", status: "Interview" }
      ]
    });

    expect(res.status).toBe(400);
    expect(actions(fetchMock)).not.toContain("upsert");
  });

  test("an unknown id in a batch 404s the whole batch", async () => {
    const fetchMock = stubAppsScript();

    const res = await call({
      updates: [
        { id: "row-1", status: "Rejected" },
        { id: "no-such-row", status: "Rejected" }
      ]
    });

    expect(res.status).toBe(404);
    expect(actions(fetchMock)).not.toContain("upsert");
  });
});
