/**
 * One-page PDF renderer (real, selectable text -- ATS parsers can read it).
 *
 * Runs in the browser, where jsPDF is fully supported, and returns a Blob so the
 * same bytes can be downloaded and archived to R2.
 *
 * Sizing strategy -- "grow to fill", not "shrink to fit".
 * An earlier version only ever stepped the type down from a fixed size, so a
 * short resume rendered small with a blank lower third. Instead this searches
 * for the LARGEST body size that still fits one page, keeps a hard readability
 * floor, and then redistributes whatever vertical space is left over into the
 * gaps between sections -- so slack becomes breathing room between blocks
 * rather than dead space at the bottom of the page.
 */

import { jsPDF } from "https://esm.sh/jspdf@2.5.2";
import { emphasize } from "./emphasis.js";

const PAGE = { w: 612, h: 792 }; // Letter, points
const MARGIN = { x: 38, top: 40, bottom: 34 };

// Body type is the master dimension; everything else derives from it.
const BODY_MAX = 11.5;
const BODY_COMFORT = 10.25; // below this we would rather drop content than shrink
const BODY_MIN = 9.5; // hard floor -- never render smaller than this
const BODY_STEP = 0.25;

export function buildResumePdf(profile, model, options = {}) {
  const headline = options.headline || profile.headline || "";
  const limit = PAGE.h - MARGIN.bottom;
  const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });

  const fits = (content, body, bonus = 0) =>
    layout(doc, profile, content, headline, config(body, bonus), false) <= limit;

  const options_ = variants(model);
  let chosen = null;

  // Prefer full content at a comfortable size; only then trade content away;
  // only then drop below comfort, never below the floor.
  for (const floor of [BODY_COMFORT, BODY_MIN]) {
    for (const content of options_) {
      for (let body = BODY_MAX; body >= floor - 1e-9; body -= BODY_STEP) {
        if (fits(content, body)) {
          chosen = { content, body };
          break;
        }
      }
      if (chosen) break;
    }
    if (chosen) break;
  }

  if (!chosen) {
    chosen = { content: options_[options_.length - 1], body: BODY_MIN };
  }

  // Turn leftover height into inter-section breathing room.
  const used = layout(doc, profile, chosen.content, headline, config(chosen.body), false);
  const sections = countSections(chosen.content);
  const slack = Math.max(0, limit - used);
  const bonus = sections ? Math.min(slack / sections, chosen.body * 1.1) : 0;

  const cfg = config(chosen.body, bonus);
  layout(doc, profile, chosen.content, headline, cfg, true);
  doc.setProperties({ title: `${profile.name} - Resume`, author: profile.name });

  return {
    blob: doc.output("blob"),
    pages: doc.getNumberOfPages(),
    bodySize: Number(chosen.body.toFixed(2)),
    fill: Number((layout(doc, profile, chosen.content, headline, cfg, false) / limit).toFixed(3))
  };
}

function countSections(content) {
  return [
    content.summary,
    content.skills?.length,
    content.experience?.length,
    content.projects?.length,
    content.education?.length
  ].filter(Boolean).length;
}

/** Content reductions, richest first -- only reached if type would go too small. */
function variants(model) {
  const list = [model];
  const projects = model.projects || [];

  if (projects.length > 2) list.push({ ...model, projects: projects.slice(0, 2) });
  if (projects.length > 1) list.push({ ...model, projects: projects.slice(0, 1) });

  // Trim the weakest (last) bullet of each role before giving up projects entirely.
  const trimmed = {
    ...model,
    projects: projects.slice(0, 1),
    experience: (model.experience || []).map((role) => ({
      ...role,
      bullets: (role.bullets || []).slice(0, Math.max(2, (role.bullets || []).length - 1))
    }))
  };
  list.push(trimmed);
  list.push({ ...trimmed, projects: [] });

  return list;
}

function config(body, gapBonus = 0) {
  return {
    body,
    name: body * 1.72,
    headline: body * 0.98,
    contact: body * 0.86,
    section: body * 1.02,
    entry: body * 1.0,
    lead: body * 1.24,
    gapSection: body * 0.9 + gapBonus,
    gapEntry: body * 0.5,
    indent: body * 1.05
  };
}

function layout(doc, profile, content, headline, cfg, paint) {
  const left = MARGIN.x;
  const right = PAGE.w - MARGIN.x;
  const width = right - left;
  const center = PAGE.w / 2;
  let y = MARGIN.top;

  // Primacy: the name and the target-role headline are the anchor.
  font(doc, cfg.name, "bold");
  if (paint) doc.text(profile.name.toUpperCase(), center, y, { align: "center" });
  y += cfg.name * 0.95;

  if (headline) {
    font(doc, cfg.headline, "bold");
    const lines = doc.splitTextToSize(headline, width);
    if (paint) doc.text(lines, center, y, { align: "center" });
    y += lines.length * cfg.headline * 1.3;
  }

  const c = profile.contacts || {};
  font(doc, cfg.contact, "normal");
  const row1 = [c.location, c.email, c.phone].filter(Boolean).join("  |  ");
  if (row1) {
    if (paint) doc.text(row1, center, y, { align: "center" });
    y += cfg.contact * 1.3;
  }
  const row2 = [c.linkedin, c.github, c.portfolio].filter(Boolean).map(bare).join("  |  ");
  if (row2) {
    if (paint) doc.text(row2, center, y, { align: "center" });
    y += cfg.contact * 1.1;
  }

  if (content.summary) {
    y = section(doc, "Summary", y, left, right, cfg, paint);
    y = rich(doc, emphasize(content.summary), left, y, width, cfg, paint);
  }

  if (content.skills?.length) {
    y = section(doc, "Skills", y, left, right, cfg, paint);
    for (const group of content.skills) {
      y = labelled(doc, `${group.category}: `, group.items.join(", "), left, y, width, cfg, paint);
    }
  }

  if (content.experience?.length) {
    y = section(doc, "Experience", y, left, right, cfg, paint);
    content.experience.forEach((role, i) => {
      if (i) y += cfg.gapEntry;
      const title = [role.title, [role.company, role.location].filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(" | ");
      y = entryRow(doc, title, role.dates, left, right, y, cfg, paint);
      for (const text of role.bullets || []) {
        y = rich(doc, emphasize(text), left + cfg.indent, y, width - cfg.indent, cfg, paint, left);
      }
    });
  }

  if (content.projects?.length) {
    y = section(doc, "Projects", y, left, right, cfg, paint);
    content.projects.forEach((p, i) => {
      if (i) y += cfg.gapEntry * 0.7;
      const title = p.tech?.length ? `${p.name} | ${p.tech.join(", ")}` : p.name;
      font(doc, cfg.entry, "bold");
      const titleLines = doc.splitTextToSize(title, width);
      if (paint) doc.text(titleLines, left, y);
      y += titleLines.length * cfg.lead;
      if (p.bullet) y = rich(doc, emphasize(p.bullet), left, y, width, cfg, paint);
    });
  }

  // Recency: education lands last, where it leaves a lasting impression.
  if (content.education?.length) {
    y = section(doc, "Education", y, left, right, cfg, paint);
    content.education.forEach((e, i) => {
      if (i) y += cfg.gapEntry * 0.7;
      y = entryRow(
        doc,
        [e.school, e.location].filter(Boolean).join(", "),
        e.dates,
        left,
        right,
        y,
        cfg,
        paint
      );
      const detail = [e.degree, e.gpa ? `GPA ${e.gpa}` : ""].filter(Boolean).join(" | ");
      if (detail) y = rich(doc, emphasize(detail), left, y, width, cfg, paint);
    });
  }

  return y;
}

function font(doc, size, style) {
  doc.setFont("times", style);
  doc.setFontSize(size);
}

function section(doc, title, y, left, right, cfg, paint) {
  y += cfg.gapSection;
  font(doc, cfg.section, "bold");
  if (paint) doc.text(title.toUpperCase(), left, y);
  const rule = y + 3;
  if (paint) {
    doc.setLineWidth(0.7);
    doc.line(left, rule, right, rule);
  }
  return rule + cfg.lead * 0.95;
}

/**
 * Draw mixed bold/normal runs with word-level wrapping. jsPDF has no rich-text
 * primitive, so words are measured individually in their own weight and placed
 * by hand. `bulletX`, when given, draws a bullet glyph on the first line.
 */
function rich(doc, runs, x, y, width, cfg, paint, bulletX) {
  const words = [];
  for (const run of runs) {
    for (const piece of run.text.split(/(\s+)/)) {
      if (piece === "") continue;
      words.push({ text: piece, bold: run.bold, space: /^\s+$/.test(piece) });
    }
  }

  const lines = [[]];
  let used = 0;

  for (const word of words) {
    font(doc, cfg.body, word.bold ? "bold" : "normal");
    const w = doc.getTextWidth(word.text);
    const current = lines[lines.length - 1];

    if (word.space) {
      if (used > 0) {
        current.push(word);
        used += w;
      }
      continue;
    }

    if (used + w > width && used > 0) {
      while (current.length && current[current.length - 1].space) current.pop();
      lines.push([word]);
      used = w;
    } else {
      current.push(word);
      used += w;
    }
  }

  if (paint) {
    if (bulletX !== undefined) {
      font(doc, cfg.body, "normal");
      doc.text("•", bulletX + 2, y);
    }
    let lineY = y;
    for (const line of lines) {
      let cursor = x;
      for (const word of line) {
        font(doc, cfg.body, word.bold ? "bold" : "normal");
        doc.text(word.text, cursor, lineY);
        cursor += doc.getTextWidth(word.text);
      }
      lineY += cfg.lead;
    }
  }

  return y + lines.length * cfg.lead;
}

/** Bold label, normal text flowing after it, wrapping back to the margin. */
function labelled(doc, label, rest, left, y, width, cfg, paint) {
  font(doc, cfg.body, "bold");
  const labelWidth = doc.getTextWidth(label);
  if (paint) doc.text(label, left, y);

  font(doc, cfg.body, "normal");
  const first = doc.splitTextToSize(rest, width - labelWidth);
  if (!first.length) return y + cfg.lead;

  if (paint) doc.text(first[0], left + labelWidth, y);
  if (first.length === 1) return y + cfg.lead;

  const remainder = rest.slice(first[0].length).trim();
  const wrapped = doc.splitTextToSize(remainder, width);
  if (paint) doc.text(wrapped, left, y + cfg.lead);
  return y + (1 + wrapped.length) * cfg.lead;
}

function entryRow(doc, leftText, rightText, left, right, y, cfg, paint) {
  font(doc, cfg.entry, "bold");
  const rightWidth = rightText ? doc.getTextWidth(rightText) : 0;
  const lines = doc.splitTextToSize(leftText, right - left - rightWidth - 10);
  if (paint) {
    doc.text(lines, left, y);
    if (rightText) doc.text(rightText, right, y, { align: "right" });
  }
  return y + lines.length * cfg.lead;
}

function bare(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}
