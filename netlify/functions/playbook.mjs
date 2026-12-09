import { timingSafeEqual } from 'node:crypto';
import { PLAYBOOK_HTML } from './playbook-html.mjs';

const NOT_FOUND = {
  statusCode: 404,
  headers: {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow'
  },
  body: 'Not found'
};

export async function handler(event) {
  const expected = process.env.PLAYBOOK_ACCESS_KEY;
  const candidate = event.queryStringParameters?.key;
  if (
    typeof expected !== 'string' ||
    !/^[a-f0-9]{32,128}$/i.test(expected) ||
    typeof candidate !== 'string' ||
    candidate.length !== expected.length ||
    !/^[a-f0-9]{32,128}$/i.test(candidate) ||
    !timingSafeEqual(Buffer.from(candidate), Buffer.from(expected))
  ) {
    return NOT_FOUND;
  }

  const bodyStart = PLAYBOOK_HTML.indexOf('<div class="wrap">');
  if (bodyStart < 0) {
    return { statusCode: 500, headers: NOT_FOUND.headers, body: 'Playbook page unavailable' };
  }
  const head = PLAYBOOK_HTML.slice(0, bodyStart);
  const body = PLAYBOOK_HTML.slice(bodyStart);

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    },
    body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
      head +
      '</head><body>' +
      body +
      '</body></html>'
  };
}
