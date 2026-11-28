/**
 * Apply -- archive the generated resume to R2, then upsert one row into the
 * Applications sheet through the existing Apps Script web app.
 *
 * Runs server-side on purpose: it keeps APPS_SCRIPT_URL out of the browser and
 * sidesteps the CORS preflight that Apps Script handles badly. Apps Script also
 * answers a POST with a 302 to script.googleusercontent.com, which fetch follows
 * for us, so the real body arrives on res.text().
 */

import { json, fail } from "../../src/http.js";
import { STATUSES } from "../../public/status.js";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * The sheet's current row for this id, or null.
 *
 * Best-effort on purpose: if the read fails, the application still gets
 * logged. Losing a status on a re-click is bad; losing the whole application
 * because a read hiccuped is worse.
 */
async function readRow(env, id) {
  try {
    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "list" })
    });
    const payload = JSON.parse(await res.text());
    if (!payload || payload.ok === false || !Array.isArray(payload.rows)) return null;
    return payload.rows.find((r) => String(r.id) === String(id)) || null;
  } catch {
    return null;
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const {
      resumeId,
      jobUrl = "",
      analysis,
      pdfBase64,
      docxBase64,
      status = STATUSES[0],
      notes = ""
    } = await request.json();

    if (!resumeId) return json({ error: "resumeId is required." }, 400);
    if (!analysis || !analysis.company) return json({ error: "Run Analyze before applying." }, 400);
    if (!env.APPS_SCRIPT_URL) return json({ error: "APPS_SCRIPT_URL is not configured." }, 500);

    const id = safeId(resumeId);
    const origin = new URL(request.url).origin;

    let archived = false;
    if (env.RESUMES) {
      if (pdfBase64) {
        await env.RESUMES.put(`resumes/${id}.pdf`, decodeBase64(pdfBase64), {
          httpMetadata: { contentType: "application/pdf" }
        });
        archived = true;
      }
      if (docxBase64) {
        await env.RESUMES.put(`resumes/${id}.docx`, decodeBase64(docxBase64), {
          httpMetadata: { contentType: DOCX_MIME }
        });
        archived = true;
      }
    }

    const now = new Date().toISOString();
    const fit = Number.isFinite(analysis.fitScore) ? `Fit ${analysis.fitScore}/100` : "Fit n/a";

    // Keys must match the Apps Script HEADERS array exactly.
    const row = {
      id,
      company: analysis.company,
      title: analysis.title || "",
      location: analysis.location || "",
      jobType: analysis.jobType || "",
      // Written even before the Apps Script HEADERS lists it -- upsertRows_
      // only writes keys it knows, so an unknown key is ignored, not an error.
      arrangement: analysis.arrangement || "",
      experience: analysis.experience || "",
      platform: derivePlatform(jobUrl),
      url: jobUrl,
      resume: archived ? `${origin}/resume/${id}` : "",
      status,
      appliedDate: now,
      statusUpdatedAt: now,
      notes: [String(notes).trim(), `${fit} - ${analysis.rationale || ""}`.trim()]
        .filter(Boolean)
        .join(" | ")
    };

    // Apply stays enabled after logging, so clicking it again upserts this
    // same id. Since the dashboard can now change a status, a blind rewrite
    // would revert it, reset the 30-day clock, and blank any column this
    // endpoint does not know about. Read the existing row first and keep the
    // parts that are not ours to set.
    const existing = await readRow(env, id);
    const merged = existing
      ? { ...existing, ...row, status: existing.status, statusUpdatedAt: existing.statusUpdatedAt }
      : row;

    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "upsert", rows: [merged] })
    });

    const text = await res.text();
    let sheet;
    try {
      sheet = JSON.parse(text);
    } catch {
      sheet = { ok: false, error: "Apps Script did not return JSON", raw: text.slice(0, 300) };
    }

    if (!res.ok || sheet.ok === false) {
      return json({ ok: false, error: sheet.error || `Apps Script responded ${res.status}`, row: merged }, 502);
    }

    return json({
      ok: true,
      row: merged,
      resumeLink: row.resume,
      appended: sheet.appended ?? 0,
      updated: sheet.updated ?? 0
    });
  } catch (err) {
    return fail(err);
  }
}

function safeId(value) {
  return String(value).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
}

function decodeBase64(value) {
  const payload = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const PLATFORMS = [
  ["greenhouse", "Greenhouse"],
  ["lever.co", "Lever"],
  ["myworkdayjobs", "Workday"],
  ["workday", "Workday"],
  ["ashbyhq", "Ashby"],
  ["smartrecruiters", "SmartRecruiters"],
  ["icims", "iCIMS"],
  ["taleo", "Taleo"],
  ["jobvite", "Jobvite"],
  ["bamboohr", "BambooHR"],
  ["linkedin", "LinkedIn"],
  ["indeed", "Indeed"],
  ["dice.com", "Dice"],
  ["glassdoor", "Glassdoor"],
  ["wellfound", "Wellfound"],
  ["simplify", "Simplify"]
];

function derivePlatform(url) {
  if (!url) return "Direct";
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "Direct";
  }
  for (const [needle, label] of PLATFORMS) {
    if (host.includes(needle)) return label;
  }
  return host.replace(/^www\./, "");
}
