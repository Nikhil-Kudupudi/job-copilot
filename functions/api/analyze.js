/**
 * Agent A -- read the job description and extract the tracking fields.
 *
 * The fit score is NOT asked of the model. Identical requests at temperature 0
 * scored 65 / 68 / 72, one of which crossed the apply threshold, because hosted
 * inference varies run to run. The number is computed in src/score.js from the
 * posting text instead, so the same posting always scores the same.
 */

import { chat } from "../../src/model.js";
import { analyzeSchema } from "../../src/schema.js";
import { scoreJob } from "../../src/score.js";
import { classifyText } from "../../public/jobdims.js";
import { json, fail } from "../../src/http.js";
import profile from "../../public/profile.json";

const SYSTEM = `You extract facts from job postings. You do not evaluate or score them.

Report what the posting actually says, never what it implies and never anything you infer about the candidate. Use "Unknown" for a missing string and null for a missing salary. Copy the title and company exactly as written. For "experience", quote the requirement as stated ("4+ years", "Senior", "Unknown") rather than normalising it.

Keep "skills" to the concrete technologies and tools the posting names. Keep "requirements" to the hard, stated requirements, each in its shortest useful form.

"jobType" and "arrangement" are two separate dimensions and must never be mixed. "jobType" takes an employment type (Full-time, Part-time, Contract, Internship); "arrangement" takes where the work happens (On site, Hybrid, Remote). A posting saying "Full-time, hybrid in Boston" sets jobType to Full-time and arrangement to Hybrid. A posting that states only one leaves the other "Unknown".

When a posting is an internship or co-op, jobType is "Internship" even if it also describes full-time hours -- "a full-time internship running 40 hours per week" is an Internship, not Full-time.`;

export async function onRequestPost({ request, env }) {
  try {
    const { jd = "", jobUrl = "" } = await request.json();
    const text = String(jd).trim();

    if (text.length < 40) {
      return json({ error: "Paste the full job description - at least a few sentences." }, 400);
    }

    const extracted = await chat({
      env,
      system: SYSTEM,
      schema: analyzeSchema,
      schemaName: "job_posting",
      // Extraction should not wander either, even though the score no longer
      // depends on it.
      temperature: 0,
      user: [jobUrl ? `JOB URL: ${jobUrl}` : "", "JOB DESCRIPTION", text]
        .filter(Boolean)
        .join("\n")
    });

    // Backstop for the two job dimensions: if the model left one unstated,
    // recover it from the posting text with the same rules the dashboard uses.
    const derived = classifyText(text);
    if (unstated(extracted.jobType)) extracted.jobType = derived.employment;
    if (unstated(extracted.arrangement)) extracted.arrangement = derived.arrangement;

    // Deterministic: a pure function of the posting text and the master profile.
    const scored = scoreJob(text, profile, {
      requiredYears: firstNumber(extracted.experience)
    });

    return json({ ...extracted, ...scored });
  } catch (err) {
    return fail(err);
  }
}

function unstated(value) {
  const text = String(value ?? "").trim().toLowerCase();
  return !text || text === "unknown" || text === "not stated" || text === "n/a";
}

/** Fallback hint when the posting states its requirement only in prose. */
function firstNumber(value) {
  const match = String(value ?? "").match(/(\d{1,2})/);
  return match ? Number(match[1]) : null;
}
