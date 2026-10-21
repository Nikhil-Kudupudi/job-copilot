/**
 * Editable .docx renderer -- same content model as the PDF, for when you want to
 * hand-tweak wording in Word before submitting.
 *
 * Runs in the browser (the docx library is fully supported there) and returns a
 * Blob, so the same bytes can be downloaded and archived to R2.
 *
 * Sizes are half-points: size 19 == 9.5pt. Margins are 0.5in for a minimal border.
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

const FONT = "Times New Roman";
const RIGHT_TAB = convertInchesToTwip(7.5); // 8.5in page - 0.5in margins each side

export async function buildResumeDocx(profile, model, options = {}) {
  const headline = options.headline || profile.headline || "";
  const c = profile.contacts || {};
  const children = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 20 },
      children: [run(profile.name.toUpperCase(), { bold: true, size: 34 })]
    })
  );

  if (headline) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 20 },
        children: [run(headline, { bold: true, size: 19 })]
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
      children.push(
        new Paragraph({
          spacing: { after: 20, line: 240 },
          children: [
            run(`${group.category}: `, { bold: true }),
            run(group.items.join(", "))
          ]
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
          spacing: { before: 60, after: 10 },
          children: [run(title, { bold: true, size: 20 })]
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
    styles: { default: { document: { run: { font: FONT, size: 19 } } } },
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
  return new TextRun({ text, font: FONT, size: opts.size ?? 19, bold: !!opts.bold });
}

function centered(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 20 },
    children: [run(text, { size: 17 })]
  });
}

function heading(text) {
  return new Paragraph({
    spacing: { before: 150, after: 60 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "000000", space: 1 } },
    children: [run(text.toUpperCase(), { bold: true, size: 21 })]
  });
}

function body(text) {
  return new Paragraph({
    spacing: { after: 20, line: 240 },
    children: [run(text)]
  });
}

/** Bold title on the left, dates flush right via a right-aligned tab stop. */
function entryRow(leftText, rightText) {
  return new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_TAB }],
    spacing: { before: 80, after: 20 },
    children: [
      run(leftText, { bold: true, size: 20 }),
      run(`\t${rightText || ""}`, { bold: true, size: 20 })
    ]
  });
}

/**
 * A literal bullet glyph with a hanging indent, rather than docx numbering
 * definitions -- fewer moving parts and it round-trips cleanly through Word.
 */
function bulletItem(text) {
  return new Paragraph({
    spacing: { after: 20, line: 240 },
    indent: { left: convertInchesToTwip(0.2), hanging: convertInchesToTwip(0.2) },
    children: [run(`•  ${text}`)]
  });
}

function bare(url) {
  return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
}
