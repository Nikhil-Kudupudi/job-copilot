/**
 * Provider-agnostic model adapter.
 *
 * Everything speaks the OpenAI Chat Completions shape, so swapping providers is
 * config only -- MODEL_BASE_URL + MODEL_NAME + MODEL_API_KEY. No code change.
 *
 *   Gemini (default) https://generativelanguage.googleapis.com/v1beta/openai  gemini-2.5-flash
 *   Groq             https://api.groq.com/openai/v1                          llama-3.3-70b-versatile
 *   OpenRouter       https://openrouter.ai/api/v1                            <any>
 */

const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";
const DEFAULT_MODEL = "gemini-2.5-flash";

/**
 * Send one structured-JSON request and return the parsed object.
 * Throws with a readable message so the UI can surface quota/key problems.
 */
export async function chat({ env, system, user, schema, schemaName = "result", temperature = 0.2, maxTokens = 4096 }) {
  const base = (env.MODEL_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
  const model = env.MODEL_NAME || DEFAULT_MODEL;
  const key = env.MODEL_API_KEY;

  if (!key) {
    throw new Error("MODEL_API_KEY is not set. Add it to .dev.vars for local dev, or as a Pages secret in production.");
  }

  const body = {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user }
    ],
    temperature,
    max_tokens: maxTokens,
    response_format: schema
      ? { type: "json_schema", json_schema: { name: schemaName, schema, strict: true } }
      : { type: "json_object" }
  };

  let res = await post(base, key, body);

  // Not every OpenAI-compatible provider accepts json_schema. Retry once in
  // plain json_object mode with the schema described in the system prompt.
  if (!res.ok && schema) {
    const errText = await res.text();
    if (/response_format|json_schema|schema|unsupported/i.test(errText)) {
      body.response_format = { type: "json_object" };
      body.messages[0].content +=
        "\n\nReturn ONLY a JSON object matching this JSON Schema. No markdown, no commentary:\n" +
        JSON.stringify(schema);
      res = await post(base, key, body);
    } else {
      throw new Error(describe(res.status, errText));
    }
  }

  if (!res.ok) {
    throw new Error(describe(res.status, await res.text()));
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error("Model returned an empty response.");
  return parseJson(content);
}

function post(base, key, body) {
  return fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function describe(status, text) {
  const snippet = (text || "").slice(0, 400);
  if (status === 401 || status === 403) return `Model rejected the API key (${status}). Check MODEL_API_KEY. ${snippet}`;
  if (status === 429) return `Model rate limit / quota exceeded (429). Free tiers reset after a short wait. ${snippet}`;
  return `Model error ${status}: ${snippet}`;
}

/** JSON mode is not guaranteed everywhere -- tolerate fences and stray prose. */
function parseJson(text) {
  if (typeof text !== "string") return text;
  let s = text.trim();

  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) s = fenced[1].trim();

  try {
    return JSON.parse(s);
  } catch {
    const start = s.indexOf("{");
    const end = s.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(s.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error(`Model did not return valid JSON. Received: ${s.slice(0, 200)}`);
  }
}
