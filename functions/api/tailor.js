/** Agent B -- pick and tailor resume content from the master profile for this job. */

import { chat } from "../../src/model.js";
import { tailorSchema } from "../../src/schema.js";
import { json, fail } from "../../src/http.js";
import { checkBullets } from "../../src/writing.js";
import profile from "../../public/profile.json";

const SYSTEM = `You are an expert resume writer producing a ONE-PAGE, ATS-friendly resume tailored to a specific job.

Truthfulness is absolute:
- Use ONLY facts found in the master profile. Never invent an employer, date, metric, degree or skill.
- You may reword and re-order, and you may drop anything irrelevant, but you may not add.
- Copy company, location, dates, school, degree and gpa VERBATIM from the master profile.
- For each role pick the entry from titleOptions that best matches the target job; if none fits, use defaultTitle.
- Pick skills only from the master profile's skill lists; order categories and items so the job's must-haves appear first.

One page is a hard constraint. Stay inside this budget:
- summary: 2 sentences, under 320 characters, naming the target role's core stack.
- skills: at most 5 categories, at most 10 items each.
- experience: every role in the profile, newest first. Newest role at most 5 bullets, each other role at most 4.
- each bullet: one line, under 180 characters.
- projects: the 2-3 most relevant, one sentence each.
- education: keep the master's entries, newest first.

Recruiters spend about 7.4 seconds on a first pass and scan in an F-pattern, so write for a glance, not a read:

- DISTINCT VERBS. Every bullet across the whole resume must open with a DIFFERENT verb. Two bullets starting with the same verb -- or with two forms of it, like "Built" and "Building" -- read as one idea written twice. Present numbers as digits throughout, never spelled out in words.
- ANCHORING. Whatever comes first in a bullet frames everything after it. Open with a strong past-tense verb and put the measured outcome in the FIRST clause, before the method, tool or context. Write "Raised address-match accuracy from 95% to 99.9% across 20M+ records using probabilistic matching", not "Used probabilistic matching to raise accuracy". Never bury a number behind a clause of setup.
- PRIMACY within each role. Order bullets strongest-metric-first: the bullet with the biggest, most job-relevant number goes first, the weakest goes last.
- PRIMACY of the document. The summary is the anchor for the whole resume, so it must carry the single most impressive number that is relevant to THIS job.
- FRAMING. State the value delivered, not the problem endured: "cut turnaround from 2 weeks to 24 hours" beats "fixed a slow vendor process".
- Keep every number exactly as the master profile states it. Front-loading a metric must never change it.

Mirror the job's own vocabulary wherever the profile genuinely supports it, so keyword screens pass.`;

export async function onRequestPost({ request, env }) {
  try {
    const { jd = "", analysis = null } = await request.json();

    if (String(jd).trim().length < 40) {
      return json({ error: "Paste the full job description before generating a resume." }, 400);
    }

    const tailored = await chat({
      env,
      system: SYSTEM,
      schema: tailorSchema,
      schemaName: "tailored_resume",
      maxTokens: 6144,
      user: [
        "MASTER PROFILE (the only source of truth):",
        JSON.stringify(profile, null, 1),
        "",
        analysis ? `TARGET JOB ANALYSIS:\n${JSON.stringify(analysis, null, 1)}` : "",
        "",
        "JOB DESCRIPTION:",
        String(jd).trim(),
        "",
        "Produce the tailored one-page resume JSON now."
      ].filter(Boolean).join("\n")
    });

    // Nested rather than spread at the top level: a reserved key that one day
    // collides with a schema field is the worse failure.
    // Advisory only -- never let a check throw away a resume the model was
    // already paid to write.
    let warnings = [];
    try {
      warnings = checkBullets(tailored);
    } catch {
      warnings = [];
    }

    return json({ content: tailored, warnings });
  } catch (err) {
    return fail(err);
  }
}
