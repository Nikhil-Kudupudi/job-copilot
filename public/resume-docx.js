/**
 * Editable .docx renderer -- same content model and same emphasis rules as the
 * PDF, for when you want to hand-tweak wording in Word before submitting.
 *
 * Runs in the browser (the docx library is fully supported there) and returns a
 * Blob, so the same bytes can be downloaded and archived to R2.
 *
 * Sizes are half-points: size 21 == 10.5pt. Word reflows text itself, so there
 * is no measure-and-fit pass here as there is in the PDF -- the authoritative
 * one-page guarantee is the PDF, and this stays close to it by using the same
 * content budget and a comparable type size.
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
  TabStopType,
  convertInchesToTwip
} from "https://esm.sh/docx@8.5.0";

import { emphasize } from "./emphasis.js";

const FONT = "Times New Roman";
const BODY = 21; // 10.5pt
const RIGHT_TAB = convertInchesToTwip(7.5); // 8.5in page - 0.5in margins each side

export async function buildResumeDocx(profile, model, options = {}) {
  const headline = options.headline || profile.headline || "";
  const c = profile.contacts || {};
  const children = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 20 },
      children: [run(profile.name.toUpperCase(), { bold: true, size: 36 })]
    })
  );

  if (headline) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 20 },
        children: [run(headline, { bold: true, size: 21 })]
      })
    );
  }

  const row1 = [c.location, c.email, c.phone].filter(Boolean).join("  |  ");
  if (row1) children.push(centered(row1));

  const row2 = [c.linkedin, c.github, c.portfolio].filter(Boolean).map(bare).join("  |  ");
  if (row2) children.push(centered(row2));

  if (model.summary) {
    children.push(heading("Summary"));
    children.push(body(model.summary));
  }

  if (model.skills?.length) {
    children.push(heading("Skills"));
    for (const group of model.skills) {
      // Plain text here on purpose: digits inside skill names are not metrics.
      children.push(
        new Paragraph({
          spacing: { after: 30, line: 250 },
          children: [run(`${group.category}: `, { bold: true }), run(group.items.join(", "))]
        })
      );
    }
  }

  if (model.experience?.length) {
    children.push(heading("Experience"));
    for (const role of model.experience) {
      const title = [role.title, [role.company, role.location].filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(" | ");
      children.push(entryRow(title, role.dates));
      for (const text of role.bullets || []) children.push(bulletItem(text));
    }
  }

  if (model.projects?.length) {
    children.push(heading("Projects"));
    for (const project of model.projects) {
      const title = project.tech?.length
        ? `${project.name} | ${project.tech.join(", ")}`
        : project.name;
      children.push(
        new Paragraph({
          spacing: { before: 70, after: 10 },
          children: [run(title, { bold: true, size: 22 })]
        })
      );
      if (project.bullet) children.push(body(project.bullet));
    }
  }

  if (model.education?.length) {
    children.push(heading("Education"));
    for (const e of model.education) {
      children.push(entryRow([e.school, e.location].filter(Boolean).join(", "), e.dates));
      const detail = [e.degree, e.gpa ? `GPA ${e.gpa}` : ""].filter(Boolean).join(" | ");
      if (detail) children.push(body(detail));
    }
  }

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: BODY } } } },
    sections: [
      {
        properties: {
          page: { margin: { top: 720, right: 720, bottom: 720, left: 720 } }
        },
        children
      }
    ]
  });

  return { blob: await Packer.toBlob(doc) };
}

function run(text, opts = {}) {
  return new TextRun({ text, font: FONT, size: opts.size ?? BODY, bold: !!opts.bold });
}

/** Prose with its metrics bolded, so numbers survive a 7-second scan. */
function emphasized(text, opts = {}) {
  return emphasize(text).map((piece) => run(piece.text, { ...opts, bold: piece.bold }));
}

function centered(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 20 },
    children: [run(text, { size: 18 })]
  });
}

function heading(text) {
  return new Paragraph({
    spacing: { before: 170, after: 70 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "000000", space: 1 } },
    children: [run(text.toUpperCase(), { bold: true, size: 23 })]
  });
}

function body(text) {
  return new Paragraph({
    spacing: { after: 30, line: 250 },
    children: emphasized(text)
  });
}

/** Bold title on the left, dates flush right via a right-aligned tab stop. */
function entryRow(leftText, rightText) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_TAB }],
    spacing: { before: 90, after: 20 },
    children: [
      run(leftText, { bold: true, size: 22 }),
      run(`\t${rightText || ""}`, { bold: true, size: 22 })
    ]
  });
}

/**
 * A literal bullet glyph with a hanging indent, rather than docx numbering
 * definitions -- fewer moving parts and it round-trips cleanly through Word.
 */
function bulletItem(text) {
  return new Paragraph({
    spacing: { after: 30, line: 250 },
    indent: { left: convertInchesToTwip(0.2), hanging: convertInchesToTwip(0.2) },
    children: [run("•  "), ...emphasized(text)]
  });
}

function bare(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}
