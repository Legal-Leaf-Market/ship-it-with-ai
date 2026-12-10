const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

function keyMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || expected.length < 16) return false;
  const provided = new TextEncoder().encode(given);
  const configured = new TextEncoder().encode(expected);
  let difference = provided.length ^ configured.length;
  const length = Math.max(provided.length, configured.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (provided[index] ?? 0) ^ (configured[index] ?? 0);
  }
  return difference === 0;
}

function notFound() {
  return new Response('Not found', {
    status: 404,
    headers: HEADERS,
  });
}

export function handleAdminPlaybook(request, routeKey, configuredKey, html) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return notFound();
  if (!keyMatches(routeKey, configuredKey)) return notFound();

  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Small-business outreach playbook</title></head><body>${html}</body></html>`;
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      ...HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}
