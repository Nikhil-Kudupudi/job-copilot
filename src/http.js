export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export function fail(err, status = 500) {
  return json({ error: err instanceof Error ? err.message : String(err) }, status);
}
