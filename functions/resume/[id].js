/** Serve an archived resume out of the private R2 bucket. */

import profile from "../../public/profile.json";

/** Whoever the profile belongs to, so the filename is not hard-coded to one person. */
const WHO = String(profile?.name || "resume").replace(/[^A-Za-z0-9]+/g, "_");

const TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

export async function onRequestGet({ params, request, env }) {
  if (!env.RESUMES) {
    return new Response("R2 binding 'RESUMES' is not configured.", { status: 500 });
  }

  const id = String(params.id || "").replace(/[^a-zA-Z0-9-]/g, "");
  if (!id) return new Response("Not found", { status: 404 });

  const format = new URL(request.url).searchParams.get("format") === "docx" ? "docx" : "pdf";
  const object = await env.RESUMES.get(`resumes/${id}.${format}`);
  if (!object) return new Response("Resume not found", { status: 404 });

  return new Response(object.body, {
    headers: {
      "content-type": TYPES[format],
      // PDFs open in the browser; docx always downloads.
      "content-disposition": `${format === "pdf" ? "inline" : "attachment"}; filename="${WHO}_resume.${format}"`,
      "cache-control": "private, max-age=3600"
    }
  });
}
