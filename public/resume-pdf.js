/**
 * One-page PDF renderer (real, selectable text -- ATS parsers can read it).
 *
 * Runs in the browser, where jsPDF is fully supported, and returns a Blob so the
 * same bytes can be downloaded and archived to R2.
 *
 * Fitting one page without a layout engine: measure first, then draw. The layout
 * is run with paint=false to get its height, shrinking the type scale and then
 * dropping optional content until it fits above the bottom margin.
 */

import { jsPDF } from "https://esm.sh/jspdf@2.5.2";

const PAGE = { w: 612, h: 792 }; // Letter, points
const MARGIN = { x: 34, top: 38, bottom: 30 }; // ~0.47in -- deliberately minimal
const SCALES = [1, 0.97, 0.94, 0.91, 0.88, 0.85, 0.82];

export function buildResumePdf(profile, model, options = {}) {
  const headline = options.headline || profile.headline || "";
  const limit = PAGE.h - MARGIN.bottom;
  const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });

  let chosen = null;
  search: for (const content of variants(model)) {
    for (const scale of SCALES) {
      const cfg = config(scale);
      if (layout(doc, profile, content, headline, cfg, false) <= limit) {
        chosen = { content, cfg };
        break search;
      }
    }
  }
  if (!chosen) {
    const all = variants(model);
    chosen = { content: all[all.length - 1], cfg: config(SCALES[SCALES.length - 1]) };
  }

  layout(doc, profile, chosen.content, headline, chosen.cfg, true);
  doc.setProperties({ title: `${profile.name} - Resume`, author: profile.name });

  // pages should always be 1; surfaced so the UI can warn if the budget ever slips.
  return { blob: doc.output("blob"), pages: doc.getNumberOfPages() };
}

/** Progressive content reductions, tried in order before shrinking type further. */
function variants(model) {
  const list = [model];
  const projects = model.projects || [];
  if (projects.length > 2) list.push({ ...model, projects: projects.slice(0, 2) });
  if (projects.length > 1) list.push({ ...model, projects: projects.slice(0, 1) });
  list.push({ ...model, projects: [] });
  if ((model.education || []).length > 1) {
    list.push({ ...model, projects: [], education: model.education.slice(0, 1) });
  }
  return list;
}

function config(s) {
  return {
    name: 18 * s,
    headline: 9.8 * s,
    contact: 8.6 * s,
    section: 10 * s,
    entry: 9.6 * s,
    body: 9.4 * s,
    lead: 11.5 * s,
    gapSection: 9 * s,
    gapEntry: 4.5 * s,
    indent: 11 * s
  };
}

function layout(doc, profile, content, headline, cfg, paint) {
  const left = MARGIN.x;
  const right = PAGE.w - MARGIN.x;
  const width = right - left;
  const center = PAGE.w / 2;
  let y = MARGIN.top;

  font(doc, cfg.name, "bold");
  if (paint) doc.text(profile.name.toUpperCase(), center, y, { align: "center" });
  y += cfg.name * 0.95;

  if (headline) {
    font(doc, cfg.headline, "bold");
    const lines = doc.splitTextToSize(headline, width);
    if (paint) doc.text(lines, center, y, { align: "center" });
    y += lines.length * cfg.headline * 1.25;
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
    y = paragraph(doc, content.summary, left, y, width, cfg, paint);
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
        y = bullet(doc, text, left, y, width, cfg, paint);
      }
    });
  }

  if (content.projects?.length) {
    y = section(doc, "Projects", y, left, right, cfg, paint);
    content.projects.forEach((p, i) => {
      if (i) y += cfg.gapEntry * 0.6;
      const title = p.tech?.length ? `${p.name} | ${p.tech.join(", ")}` : p.name;
      font(doc, cfg.entry, "bold");
      const titleLines = doc.splitTextToSize(title, width);
      if (paint) doc.text(titleLines, left, y);
      y += titleLines.length * cfg.lead;
      if (p.bullet) y = paragraph(doc, p.bullet, left, y, width, cfg, paint);
    });
  }

  if (content.education?.length) {
    y = section(doc, "Education", y, left, right, cfg, paint);
    content.education.forEach((e, i) => {
      if (i) y += cfg.gapEntry * 0.6;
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
      if (detail) y = paragraph(doc, detail, left, y, width, cfg, paint);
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
  return rule + cfg.lead * 0.9;
}

function paragraph(doc, text, left, y, width, cfg, paint) {
  font(doc, cfg.body, "normal");
  const lines = doc.splitTextToSize(text, width);
  if (paint) doc.text(lines, left, y);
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
  const rest_lines = doc.splitTextToSize(remainder, width);
  if (paint) doc.text(rest_lines, left, y + cfg.lead);
  return y + (1 + rest_lines.length) * cfg.lead;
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

function bullet(doc, text, left, y, width, cfg, paint) {
  font(doc, cfg.body, "normal");
  const lines = doc.splitTextToSize(text, width - cfg.indent);
  if (paint) {
    doc.text("•", left + 2, y);
    doc.text(lines, left + cfg.indent, y);
  }
  return y + lines.length * cfg.lead;
}

function bare(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}
