/** Agent B -- pick and tailor resume content from the master profile for this job. */

import { chat } from "../../src/model.js";
import { tailorSchema } from "../../src/schema.js";
import { json, fail } from "../../src/http.js";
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
- experience: every role in the profile, newest first. Newest role at most 4 bullets, each other role at most 3.
- each bullet: one line, under 180 characters, starts with a strong past-tense verb, keeps the real numbers.
- projects: the 2-3 most relevant, one sentence each.
- education: keep the master's entries, newest first.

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

    return json(tailored);
  } catch (err) {
    return fail(err);
  }
}
