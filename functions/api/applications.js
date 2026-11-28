/**
 * Read and update the Applications sheet.
 *
 * Server-side like /api/apply, for the same two reasons: APPS_SCRIPT_URL never
 * reaches the browser, and Apps Script handles browser CORS preflight badly.
 *
 * The write path has no token of its own. The Pages project sits behind
 * Cloudflare Access, which is what gates the only page that calls this; a
 * second mechanism would be a second thing to get wrong. Validation below is
 * still mandatory -- Access stops strangers, not mistakes.
 */

import { json, fail } from "../../src/http.js";
import { findStale } from "../../src/stale.js";
import { STATUSES, isValidStatus } from "../../public/status.js";

/** Thrown for anything that should become a specific HTTP status. */
class HttpError extends Error {
  constructor(status, body) {
    super(typeof body === "string" ? body : body.error);
    this.status = status;
    this.body = typeof body === "string" ? { error: body } : body;
  }
}

/**
 * One round trip to the Apps Script web app, with its two failure modes
 * folded into 502: a non-JSON reply (usually a Google sign-in page) and an
 * explicit `ok: false`.
 */
async function callAppsScript(env, body) {
  let res;
  let text;
  try {
    res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    text = await res.text();
  } catch (err) {
    // DNS, TLS, timeout, a truncated body: upstream trouble, not our bug.
    throw new HttpError(502, { error: `Could not reach Apps Script: ${err.message}` });
  }

  let payload;
  try {
    payload = JSON.parse(text);
    if (!payload || typeof payload !== "object") throw new Error("not an object");
  } catch {
    throw new HttpError(502, {
      error: "Apps Script did not return JSON",
      raw: text.slice(0, 300)
    });
  }

  if (!res.ok || payload.ok === false) {
    throw new HttpError(502, {
      error: payload.error || `Apps Script responded ${res.status}`
    });
  }

  return payload;
}

async function listRows(env) {
  const payload = await callAppsScript(env, { action: "list" });
  return Array.isArray(payload.rows) ? payload.rows : [];
}

export async function onRequestGet({ env }) {
  try {
    if (!env.APPS_SCRIPT_URL) {
      return json({ error: "APPS_SCRIPT_URL is not configured." }, 500);
    }

    const rows = await listRows(env);

    // The 30-day rule is answered here rather than in the browser: it keeps
    // date-fns out of the page, and it keeps one implementation of the rule.
    // Reporting only -- a GET that mutates the sheet is a trap. The caller
    // decides whether to POST the updates back.
    return json({ rows, count: rows.length, stale: findStale(rows) });
  } catch (err) {
    if (err instanceof HttpError) return json(err.body, err.status);
    return fail(err);
  }
}

/**
 * Accepts either one update or a batch:
 *
 *   { id, status, preserveTimestamp? }
 *   { updates: [{ id, status, preserveTimestamp? }, ...] }
 *
 * Returns the normalised list plus whether the caller used the batch form,
 * which decides the response shape.
 */
function readUpdates(body) {
  if (body && Array.isArray(body.updates)) {
    return { updates: body.updates, batch: true };
  }
  return { updates: [body], batch: false };
}

/**
 * Validate everything before touching the network, so a bad batch costs no
 * writes at all. All-or-nothing: one bad entry rejects the whole request.
 */
function validate(updates) {
  if (updates.length === 0) {
    throw new HttpError(400, "No updates supplied.");
  }

  for (const update of updates) {
    if (!update || typeof update !== "object") {
      throw new HttpError(400, "Each update must be an object.");
    }

    if (typeof update.id !== "string" || !update.id.trim()) {
      throw new HttpError(400, "Each update needs a non-empty id.");
    }

    if (!isValidStatus(update.status)) {
      throw new HttpError(
        400,
        `Unknown status ${JSON.stringify(update.status)}. Allowed: ${STATUSES.join(", ")}.`
      );
    }

    // The caller signals intent with preserveTimestamp; the value always comes
    // from the sheet row the server just read. Accepting a timestamp from the
    // browser would let the page write any date it liked and would reintroduce
    // exactly the stale-copy trust this endpoint exists to remove.
    if ("statusUpdatedAt" in update) {
      throw new HttpError(
        400,
        "statusUpdatedAt is set by the server. Send preserveTimestamp: true to keep the existing value."
      );
    }
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.APPS_SCRIPT_URL) {
      return json({ error: "APPS_SCRIPT_URL is not configured." }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      throw new HttpError(400, "Body must be JSON.");
    }

    const { updates, batch } = readUpdates(body);
    validate(updates);

    // Re-read before write. upsertRows_ rewrites the entire sheet row from its
    // HEADERS array, so a partial write would blank every column we did not
    // send. Reading first means the row we send back is the sheet's current
    // row, not the browser's possibly-stale copy -- so a cell edited by hand
    // since the page loaded survives.
    const rows = await listRows(env);
    const byId = new Map(rows.map((row) => [String(row.id), row]));

    const merged = updates.map((update) => {
      const fresh = byId.get(update.id);
      if (!fresh) throw new HttpError(404, `No application with id ${update.id}.`);

      return {
        ...fresh,
        status: update.status,
        statusUpdatedAt: update.preserveTimestamp
          ? fresh.statusUpdatedAt
          : new Date().toISOString()
      };
    });

    await callAppsScript(env, { action: "upsert", rows: merged });

    return json(batch ? { rows: merged } : { row: merged[0] });
  } catch (err) {
    if (err instanceof HttpError) return json(err.body, err.status);
    return fail(err);
  }
}
