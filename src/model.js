/**
 * Provider-agnostic model adapter.
 *
 * Everything speaks the OpenAI Chat Completions shape, so swapping providers is
 * config only -- MODEL_BASE_URL + MODEL_NAME + MODEL_API_KEY. No code change.
 *
 *   Gemini (default) https://generativelanguage.googleapis.com/v1beta/openai
 *   Groq             https://api.groq.com/openai/v1    llama-3.3-70b-versatile
 *   OpenRouter       https://openrouter.ai/api/v1      <any>
 *
 * Two layers of resilience, both earned the hard way against the Gemini free
 * tier, where individual models return 503 UNAVAILABLE for long stretches:
 *   1. Retry the same model a few times with backoff (transient spikes).
 *   2. Fall through to the next model in MODEL_FALLBACKS (sustained outage, or
 *      a model that has been retired for newly created keys -> 404).
 */

const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";
const DEFAULT_MODEL = "gemini-3.6-flash";
const DEFAULT_FALLBACKS = "gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.8-flash";

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

/** Send one structured-JSON request and return the parsed object. */
export async function chat({
  env,
  system,
  user,
  schema,
  schemaName = "result",
  temperature = 0.2,
  maxTokens = 4096
}) {
  const base = (env.MODEL_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
  const key = env.MODEL_API_KEY;

  if (!key) {
    throw new Error(
      "MODEL_API_KEY is not set. Add it to .dev.vars for local dev, or as a Pages secret in production."
    );
  }

  const models = modelChain(env);
  let lastError = null;

  for (const model of models) {
    const result = await tryModel({
      base, key, model, system, user, schema, schemaName, temperature, maxTokens
    });

    if (result.content !== undefined) {
      if (model !== models[0]) {
        console.log(`[model] "${models[0]}" unavailable; served by fallback "${model}"`);
      }
      return parseJson(result.content);
    }

    lastError = result.error;

    // A rejected key or a malformed request fails identically on every model,
    // so only capacity problems and retired models are worth another attempt.
    if (!RETRYABLE.has(result.status) && result.status !== 404) break;
  }

  throw new Error(lastError || "Model request failed.");
}

/** Primary model first, then de-duplicated fallbacks. */
function modelChain(env) {
  const primary = env.MODEL_NAME || DEFAULT_MODEL;
  const fallbacks = String(env.MODEL_FALLBACKS ?? DEFAULT_FALLBACKS)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);

  return [...new Set([primary, ...fallbacks])];
}

async function tryModel({
  base, key, model, system, user, schema, schemaName, temperature, maxTokens
}) {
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

  let res = await send(base, key, body);

  // Not every OpenAI-compatible provider accepts json_schema. Retry once in
  // plain json_object mode with the schema described in the system prompt.
  if (!res.ok && schema) {
    const text = await res.text();
    if (/response_format|json_schema|schema|unsupported/i.test(text)) {
      body.response_format = { type: "json_object" };
      body.messages[0].content +=
        "\n\nReturn ONLY a JSON object matching this JSON Schema. No markdown, no commentary:\n" +
        JSON.stringify(schema);
      res = await send(base, key, body);
    } else {
      return { error: describe(res.status, text, model), status: res.status };
    }
  }

  if (!res.ok) {
    return { error: describe(res.status, await res.text(), model), status: res.status };
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    return { error: `Model "${model}" returned an empty response.`, status: 502 };
  }

  return { content };
}

async function send(base, key, body) {
  let response;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    response = await post(base, key, body);
    if (response.ok || !RETRYABLE.has(response.status)) return response;

    if (attempt < MAX_ATTEMPTS) {
      // Waiting here is I/O, so it does not count against Workers CPU time.
      await sleep(700 * 2 ** (attempt - 1));
    }
  }

  return response;
}

function post(base, key, body) {
  return fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function describe(status, text, model) {
  const snippet = (text || "").slice(0, 300);

  if (status === 401 || status === 403) {
    return `Model rejected the API key (${status}). Check MODEL_API_KEY. ${snippet}`;
  }
  if (status === 404) {
    return `Model "${model}" not found (404) - likely retired for this key. ${snippet}`;
  }
  if (status === 429) {
    return `Rate limit / quota exceeded (429). Free tiers reset after a short wait. ${snippet}`;
  }
  if (RETRYABLE.has(status)) {
    return `Every model was busy (last: "${model}", ${status}). This is usually temporary - try again shortly. ${snippet}`;
  }

  return `Model error ${status} on "${model}": ${snippet}`;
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
