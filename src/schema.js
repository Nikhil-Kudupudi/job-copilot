/**
 * Structured-output schemas for the two agents.
 *
 * Strict OpenAI json_schema mode wants every property listed in `required` and
 * `additionalProperties: false`, so these are written that way. Nullable fields
 * use a type union instead of being optional.
 */

export const analyzeSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    company: { type: "string", description: "Hiring company name. 'Unknown' if the JD never says." },
    title: { type: "string", description: "Role title exactly as posted." },
    location: { type: "string", description: "City, State / Remote / Hybrid - Location." },
    jobType: { type: "string", description: "Full-time, Part-time, Contract, Internship, etc." },
    experience: { type: "string", description: "Required experience as stated, e.g. '3+ years', 'Senior'." },
    seniority: { type: "string", description: "Junior, Mid, Senior, Staff, Lead or Unspecified." },
    skills: { type: "array", items: { type: "string" }, description: "Core technical skills the role asks for." },
    requirements: { type: "array", items: { type: "string" }, description: "Hard requirements, shortest form." },
    salary: { type: ["string", "null"], description: "Compensation range if stated, else null." },
    fitScore: { type: "integer", description: "0-100 match between THIS candidate and the role." },
    recommendation: { type: "string", enum: ["apply", "maybe", "skip"] },
    rationale: { type: "string", description: "One or two sentences explaining the score." }
  },
  required: [
    "company", "title", "location", "jobType", "experience", "seniority",
    "skills", "requirements", "salary", "fitScore", "recommendation", "rationale"
  ]
};

export const tailorSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string", description: "2 sentences max, tailored to this role." },
    skills: {
      type: "array",
      description: "Up to 6 categories, most relevant first.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          category: { type: "string" },
          items: { type: "array", items: { type: "string" } }
        },
        required: ["category", "items"]
      }
    },
    experience: {
      type: "array",
      description: "Every role from the master profile, newest first.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          company: { type: "string" },
          title: { type: "string" },
          location: { type: "string" },
          dates: { type: "string" },
          bullets: { type: "array", items: { type: "string" } }
        },
        required: ["company", "title", "location", "dates", "bullets"]
      }
    },
    projects: {
      type: "array",
      description: "Up to 3 most relevant projects, one line each.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          tech: { type: "array", items: { type: "string" } },
          bullet: { type: "string" }
        },
        required: ["name", "tech", "bullet"]
      }
    },
    education: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          school: { type: "string" },
          degree: { type: "string" },
          location: { type: "string" },
          gpa: { type: "string" },
          dates: { type: "string" }
        },
        required: ["school", "degree", "location", "gpa", "dates"]
      }
    }
  },
  required: ["summary", "skills", "experience", "projects", "education"]
};
