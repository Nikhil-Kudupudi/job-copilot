/**
 * Read the Applications sheet for the dashboard.
 *
 * Server-side like /api/apply, for the same two reasons: APPS_SCRIPT_URL never
 * reaches the browser, and Apps Script handles browser CORS preflight badly.
 */

import { json, fail } from "../../src/http.js";
import { findStale } from "../../src/stale.js";

export async function onRequestGet({ env }) {
  try {
    if (!env.APPS_SCRIPT_URL) {
      return json({ error: "APPS_SCRIPT_URL is not configured." }, 500);
    }

    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "list" })
    });

    const text = await res.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return json(
        { error: "Apps Script did not return JSON", raw: text.slice(0, 300) },
        502
      );
    }

    if (!res.ok || payload.ok === false) {
      return json({ error: payload.error || `Apps Script responded ${res.status}` }, 502);
    }

    const rows = Array.isArray(payload.rows) ? payload.rows : [];

    // The 30-day rule is answered here rather than in the browser: it keeps
    // date-fns out of the page, and it keeps one implementation of the rule.
    // Reporting only -- a GET that mutates the sheet is a trap. The caller
    // decides whether to POST the updates back.
    return json({ rows, count: rows.length, stale: findStale(rows) });
  } catch (err) {
    return fail(err);
  }
}
