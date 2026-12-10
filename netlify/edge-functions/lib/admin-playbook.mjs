const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function keyMatches(given, expected) {
  if (typeof expected !== 'string' || expected.length < 16 || expected.length > 256) return false;
  const actualBytes = new TextEncoder().encode(given);
  const expectedBytes = new TextEncoder().encode(expected);
  let difference = actualBytes.length ^ expectedBytes.length;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= (actualBytes[index] ?? 0) ^ expectedBytes[index];
  }
  return difference === 0;
}

function notFound() {
  return new Response('Not found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function createAdminPlaybookHandler({ expectedKey, html }) {
  return async request => {
    if (!['GET', 'HEAD'].includes(request.method)) return notFound();

    let pathname;
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      return notFound();
    }

    const match = pathname.match(/^\/admin\/([^/]+)\/playbook\/?$/);
    if (!match) return notFound();

    let givenKey;
    try {
      givenKey = decodeURIComponent(match[1]);
    } catch {
      return notFound();
    }
    if (/[\/\\\u0000-\u001f]/.test(givenKey) || !keyMatches(givenKey, expectedKey)) return notFound();

    const page = [
      '<!doctype html><html lang="en"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<meta name="robots" content="noindex,nofollow">',
      '<meta name="referrer" content="no-referrer">',
      '<title>Internal Workflow Playbook</title></head><body>',
      html,
      '</body></html>',
    ].join('');
    return new Response(request.method === 'HEAD' ? null : page, { headers: HEADERS });
  };
}
