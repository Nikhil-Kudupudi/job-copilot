/**
 * Orchestrates the three steps: analyze -> tailor -> apply.
 *
 * The model calls happen server-side (so keys stay secret); the resume files are
 * built here in the browser and handed back to /api/apply for archiving.
 */

import { clampTailored } from "./budget.js";
import nlp from "https://esm.sh/compromise@14.21.0";
import { checkBullets } from "./writing.js";
import { resumeLocation } from "./location.js";
import { emphasizeHtml } from "./emphasis.js";
import { buildResumePdf } from "./resume-pdf.js";
import { buildResumeDocx } from "./resume-docx.js";

const $ = (id) => document.getElementById(id);

const state = {
  profile: null,
  analysis: null,
  model: null, // clamped, render-ready resume content
  contactLocation: "",
  warnings: [],
  resumeId: null,
  pdfBlob: null,
  docxBlob: null
};

init();

async function init() {
  try {
    const res = await fetch("./profile.json");
    if (!res.ok) throw new Error(String(res.status));
    state.profile = await res.json();
  } catch {
    hint("input-hint", "Could not load profile.json - resume generation will not work.", "error");
  }

  $("analyze").addEventListener("click", onAnalyze);
  $("generate").addEventListener("click", onGenerate);
  $("download-pdf").addEventListener("click", () => saveFile("pdf"));
  $("download-docx").addEventListener("click", () =>
    withBusy($("download-docx"), "Building…", () => saveFile("docx"), "resume-hint")
  );
  $("apply").addEventListener("click", onApply);
}

/* ---------------------------------------------------------------- step 1 */

function onAnalyze() {
  const jd = $("jd").value.trim();
  const jobUrl = $("job-url").value.trim();

  if (jd.length < 40) {
    hint("input-hint", "Paste the full job description first.", "error");
    return;
  }

  return withBusy($("analyze"), "Analyzing…", async () => {
    const analysis = await api("/api/analyze", { jd, jobUrl });

    state.analysis = analysis;
    state.model = null;
    state.pdfBlob = null;
    state.docxBlob = null;
    state.resumeId = null;

    renderAnalysis(analysis);
    show("step-analysis");
    $("step-resume").classList.add("is-hidden");
    hint("resume-hint", "", "");
  }, "input-hint");
}

/* ---------------------------------------------------------------- step 2 */

function onGenerate() {
  const jd = $("jd").value.trim();
  if (!state.profile) {
    hint("analysis-hint", "profile.json is missing - cannot build a resume.", "error");
    return;
  }

  state.warnings = [];
  renderWarnings();

  return withBusy($("generate"), "Writing resume…", async () => {
    const tailored = await api("/api/tailor", { jd, analysis: state.analysis });

    state.model = clampTailored(tailored, state.profile);

    // Advisory only -- a check must never cost you a resume the model was
    // already paid to write.
    try {
      state.warnings = checkBullets(state.model, nlp);
    } catch {
      state.warnings = [];
    }
    state.contactLocation = resumeLocation(
      state.profile?.contacts?.location,
      state.analysis?.location
    );
    state.resumeId = crypto.randomUUID();
    state.docxBlob = null;

    const pdf = buildResumePdf(state.profile, state.model, { location: state.contactLocation });
    state.pdfBlob = pdf.blob;

    renderPreview(state.model, pdf.bodySize);
    show("step-resume");
    $("apply").disabled = false;

    if (pdf.pages > 1) {
      hint("resume-hint", `Spilled to ${pdf.pages} pages - trim bullets in profile.json.`, "error");
    } else {
      hint("resume-hint", `One page at ${pdf.bodySize}pt, ${Math.round(pdf.fill * 100)}% filled.`, "ok");
    }

    renderWarnings();
  }, "analysis-hint");
}

/* ---------------------------------------------------------------- step 3 */

async function saveFile(format) {
  const blob = format === "pdf" ? state.pdfBlob : await ensureDocx();
  if (!blob) {
    hint("resume-hint", "Generate the resume first.", "error");
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName(format);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function onApply() {
  if (!state.analysis || !state.resumeId || !state.pdfBlob) {
    hint("resume-hint", "Generate the resume first.", "error");
    return;
  }

  return withBusy($("apply"), "Logging…", async () => {
    const docx = await ensureDocx();

    const result = await api("/api/apply", {
      resumeId: state.resumeId,
      jobUrl: $("job-url").value.trim(),
      analysis: state.analysis,
      pdfBase64: await toBase64(state.pdfBlob),
      docxBase64: docx ? await toBase64(docx) : undefined
    });

    const verb = result.updated ? "updated" : "added";
    toast(`Row ${verb} in your tracker.`, "ok");
    hint("resume-hint", `Logged: ${state.analysis.company} — ${state.analysis.title}`, "ok");
    // Left enabled on purpose: the sheet upserts on id, so clicking again
    // updates this same row rather than adding one. /api/apply reads the row
    // first and keeps its status and 30-day clock, so a re-click cannot revert
    // what you set on the Tracker.
  }, "resume-hint");
}

async function ensureDocx() {
  if (!state.docxBlob && state.model) {
    state.docxBlob = (
      await buildResumeDocx(state.profile, state.model, { location: state.contactLocation })
    ).blob;
  }
  return state.docxBlob;
}

function fileName(format) {
  const company = (state.analysis?.company || "Resume")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const who = (state.profile?.name || "Resume").replace(/[^A-Za-z0-9]+/g, "_");
  return `${who}_${company || "Resume"}.${format}`;
}

/* --------------------------------------------------------------- render */

function renderAnalysis(a) {
  const score = Math.max(0, Math.min(100, Number(a.fitScore) || 0));
  const tone = score >= 70 ? "good" : score >= 50 ? "mid" : "bad";

  const fields = [
    ["Company", a.company],
    ["Title", a.title],
    ["Location", a.location],
    ["Type", a.jobType],
    ["Experience", a.experience],
    ["Seniority", a.seniority],
    ["Salary", a.salary || "Not stated"]
  ];

  $("analysis").innerHTML = `
    <div class="verdict-row">
      <div class="score ${tone}">${score}<small>/100</small></div>
      <div>
        <div class="verdict">${esc(String(a.recommendation || "").toUpperCase())}</div>
        <p class="rationale">${esc(a.rationale)}</p>
      </div>
    </div>
    <dl class="fields">
      ${fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v || "Unknown")}</dd></div>`).join("")}
    </dl>
    ${renderBreakdown(a)}
  `;
}

/**
 * Show how the score was built. The weights and per-component points come from
 * the scorer itself rather than being restated here, so this cannot drift out
 * of sync with src/score.js.
 */
function renderBreakdown(a) {
  const b = a.breakdown;
  if (!b || !b.contributions) {
    return `<div class="chips">${(a.skills || []).map((s) => `<span class="chip">${esc(s)}</span>`).join("")}</div>`;
  }

  const meters = [
    ["Skills", b.contributions.skills, b.weights.skills,
      `${Math.round(b.coverage * 100)}% of the technologies named`],
    ["Seniority", b.contributions.seniority, b.weights.seniority, seniorityNote(b)],
    ["Domain", b.contributions.domain, b.weights.domain,
      b.domainFit ? "insurance / finance overlap" : "no domain overlap"]
  ];

  const out = [];

  out.push(`<div class="meters">${meters.map(([label, got, max, note]) => `
    <div class="meter">
      <div class="meter-top"><span>${esc(label)}</span><b>${got}<small>/${max}</small></b></div>
      <div class="meter-track"><i style="width:${Math.round((got / max) * 100)}%"></i></div>
      <div class="meter-note">${esc(note)}</div>
    </div>`).join("")}</div>`);

  if (b.blockerFactor < 1) {
    out.push(
      `<p class="flag flag--block">Blocked by ${esc(b.blockers.join(", "))} ` +
        `&mdash; total multiplied by ${b.blockerFactor}</p>`
    );
  }

  if (b.lowSignal) {
    out.push(
      `<p class="flag flag--warn">No recognised technologies in this posting, ` +
        `so treat the score as low-confidence.</p>`
    );
  }

  out.push(chipGroup("You match", b.matched, "ok"));
  out.push(chipGroup("Gaps", b.missing, "gap"));
  out.push(chipGroup("Named in the posting but not scored", unscored(a), "muted"));

  return out.filter(Boolean).join("");
}

function chipGroup(label, items, kind) {
  if (!items?.length) return "";
  return `<div class="chip-group">
    <h4>${esc(label)} <span class="count">${items.length}</span></h4>
    <div class="chips">${items.map((i) => `<span class="chip chip--${kind}">${esc(i)}</span>`).join("")}</div>
  </div>`;
}

function seniorityNote(b) {
  if (b.requiredYears === null || b.requiredYears === undefined) {
    return `${b.seniority} title, no years stated`;
  }
  if (b.requiredYears > b.candidateYears) {
    return `asks ${b.requiredYears}+ years vs your ${b.candidateYears}`;
  }
  return `${b.requiredYears} years required, met`;
}

/**
 * Technologies the model saw in the posting that the scorer's vocabulary does
 * not know about -- i.e. the scorer's blind spots, worth seeing so the
 * vocabulary in src/score.js can be extended when it matters.
 */
function unscored(a) {
  const b = a.breakdown || {};
  const known = [...(b.matched || []), ...(b.missing || []), ...(b.alsoNamed || [])];
  return (a.skills || []).filter((skill) => {
    const name = String(skill).toLowerCase();
    return !known.some((term) => name.includes(term) || term.includes(name));
  });
}

function renderPreview(m, bodySize) {
  const p = state.profile;
  const c = p.contacts || {};
  const out = [];

  out.push(`<div class="r-name">${esc(p.name.toUpperCase())}</div>`);

  const row1 = [state.contactLocation || c.location, c.email, c.phone].filter(Boolean).join("  |  ");
  if (row1) out.push(`<div class="r-contact">${esc(row1)}</div>`);

  const row2 = [c.linkedin, c.github, c.portfolio].filter(Boolean).map(bare).join("  |  ");
  if (row2) out.push(`<div class="r-contact">${esc(row2)}</div>`);

  if (m.summary) {
    out.push(section("Summary"), `<p>${rich(m.summary)}</p>`);
  }

  if (m.skills?.length) {
    out.push(section("Skills"));
    for (const g of m.skills) {
      out.push(`<div class="r-skill"><b>${esc(g.category)}:</b> ${esc(g.items.join(", "))}</div>`);
    }
  }

  if (m.experience?.length) {
    out.push(section("Experience"));
    for (const r of m.experience) {
      const title = [r.title, [r.company, r.location].filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(" | ");
      out.push(
        `<div class="r-entry"><span>${esc(title)}</span><span class="r-dates">${esc(r.dates)}</span></div>`
      );
      if (r.bullets?.length) {
        out.push(`<ul>${r.bullets.map((b) => `<li>${rich(b)}</li>`).join("")}</ul>`);
      }
    }
  }

  if (m.projects?.length) {
    out.push(section("Projects"));
    for (const pr of m.projects) {
      const title = pr.tech?.length ? `${pr.name} | ${pr.tech.join(", ")}` : pr.name;
      out.push(`<div class="r-proj-title">${esc(title)}</div>`);
      if (pr.bullet) out.push(`<p>${rich(pr.bullet)}</p>`);
    }
  }

  if (m.education?.length) {
    out.push(section("Education"));
    for (const e of m.education) {
      out.push(
        `<div class="r-entry"><span>${esc([e.school, e.location].filter(Boolean).join(", "))}</span>` +
          `<span class="r-dates">${esc(e.dates)}</span></div>`
      );
      const detail = [e.degree, e.gpa ? `GPA ${e.gpa}` : ""].filter(Boolean).join(" | ");
      if (detail) out.push(`<p>${rich(detail)}</p>`);
    }
  }

  const preview = $("preview");
  // Track whatever type size the PDF renderer settled on, so what you review
  // on screen is what lands in the file.
  if (bodySize) preview.style.fontSize = `${bodySize}pt`;
  preview.innerHTML = out.join("");
}

const section = (title) => `<div class="r-section">${esc(title)}</div>`;
const rich = (text) => emphasizeHtml(text, esc);

/* --------------------------------------------------------------- helpers */

async function api(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`${path} returned a non-JSON response (${res.status}).`);
  }

  if (!res.ok || data.error) throw new Error(data.error || `${path} failed (${res.status}).`);
  return data;
}

async function withBusy(button, label, task, hintId) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  if (hintId) hint(hintId, "", "");

  try {
    await task();
  } catch (err) {
    const message = err?.message || String(err);
    if (hintId) hint(hintId, message, "error");
    toast(message, "error");
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function show(id) {
  const el = $(id);
  el.classList.remove("is-hidden");
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Harvard's two writing checks, shown beside the one-page hint.
 *
 * Warnings, never rewrites: generated text is a suggested edit, and you have
 * to be able to speak to every line. Generation is never blocked, and the PDF
 * bytes do not depend on whether one fired.
 */
function renderWarnings() {
  let host = $("resume-warnings");
  if (!host) {
    host = document.createElement("div");
    host.id = "resume-warnings";
    host.className = "resume-warnings";
    $("resume-hint").after(host);
  }

  host.innerHTML = (state.warnings || [])
    .map((w) => `<p class="hint warn"><b>${esc(w.where)}</b> &mdash; ${esc(w.message)}</p>`)
    .join("");
}

function hint(id, message, tone = "") {
  const el = $(id);
  if (el) {
    el.textContent = message;
    el.className = `hint ${tone}`.trim();
  }
}

let toastTimer;
function toast(message, tone = "") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast ${tone}`.trim();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("is-hidden"), 6000);
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the generated file."));
    reader.readAsDataURL(blob);
  });
}

function bare(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}
