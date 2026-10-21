/** Agent A -- read the job description, extract tracking fields, score the fit. */

import { chat } from "../../src/model.js";
import { analyzeSchema } from "../../src/schema.js";
import { json, fail } from "../../src/http.js";
import profile from "../../public/profile.json";

const SYSTEM = `You are a blunt, experienced technical recruiter helping ONE candidate decide whether a job is worth applying to.

Extract the posting's facts exactly as written -- never invent a company, location or salary. Use "Unknown" for a missing string and null for a missing salary.

Score fit 0-100 against the candidate profile you are given, and be honest rather than encouraging:
- Core skill overlap with the role's must-haves carries the most weight.
- Seniority match matters. This candidate has ~2.5 years of experience: a role wanting 8+ years, Staff, Principal or Director is a poor fit no matter how well the skills line up.
- Domain overlap (data/ML/backend, insurance/fintech) is a moderate positive.
- Treat these as strong negatives and say so plainly in the rationale: an active security clearance requirement, US-citizen-only or "no visa sponsorship" wording, or a stack with almost no overlap with the candidate's.

Map the score to a recommendation: 70-100 = "apply", 50-69 = "maybe", below 50 = "skip".
Keep the rationale to one or two sentences naming the single biggest reason for the score.`;

export async function onRequestPost({ request, env }) {
  try {
    const { jd = "", jobUrl = "" } = await request.json();

    if (String(jd).trim().length < 40) {
      return json({ error: "Paste the full job description - at least a few sentences." }, 400);
    }

    const analysis = await chat({
      env,
      system: SYSTEM,
      schema: analyzeSchema,
      schemaName: "job_analysis",
      // Deterministic: the same JD must score the same every time, because this
      // number drives an apply/skip decision. Tailoring keeps a little warmth.
      temperature: 0,
      user: [
        "CANDIDATE PROFILE",
        candidateBrief(profile),
        "",
        jobUrl ? `JOB URL: ${jobUrl}` : "",
        "JOB DESCRIPTION",
        String(jd).trim()
      ].filter(Boolean).join("\n")
    });

    analysis.fitScore = Math.max(0, Math.min(100, Math.round(Number(analysis.fitScore) || 0)));
    return json(analysis);
  } catch (err) {
    return fail(err);
  }
}

/** A compact profile digest -- enough to score fit without spending the whole context. */
function candidateBrief(p) {
  const skills = Object.entries(p.skills)
    .map(([group, items]) => `  ${group}: ${items.join(", ")}`)
    .join("\n");

  const roles = p.experience
    .map((e) => `  ${e.defaultTitle}, ${e.company} (${e.dates}) - ${e.tech.join(", ")}`)
    .join("\n");

  const education = p.education
    .map((e) => `  ${e.degree}, ${e.school} (${e.dates}, GPA ${e.gpa})`)
    .join("\n");

  return [
    `Name: ${p.name}`,
    `Track: ${p.headline}`,
    `Total professional experience: ${p.yearsExperience} years`,
    `Based in: ${p.contacts.location}`,
    "Skills:",
    skills,
    "Experience:",
    roles,
    "Education:",
    education
  ].join("\n");
}
