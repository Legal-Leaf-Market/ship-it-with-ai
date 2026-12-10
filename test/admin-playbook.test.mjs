import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAYBOOK_HTML } from '../netlify/edge-functions/lib/playbook-html.mjs';
import { handleAdminPlaybook } from '../netlify/edge-functions/lib/admin-playbook-response.mjs';

const validKey = 'synthetic-test-key-123';
const playbookPath = `/admin/${validKey}/playbook`;

test('configured key serves only the synthetic playbook without caching or referrers', async () => {
  const response = handleAdminPlaybook(
    new Request(`https://example.test${playbookPath}`),
    validKey,
    validKey,
    PLAYBOOK_HTML,
  );

  assert.equal(response.status, 200);
  assert.match(await response.text(), /sample records only/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
});

test('wrong, missing, and too-short configured keys all return the same not-found response', async () => {
  const cases = [
    ['wrong key', validKey, 'different-synthetic-key'],
    ['unset key', validKey, undefined],
    ['too-short configured key', 'short', 'short'],
    ['missing route key', undefined, validKey],
  ];

  for (const [label, routeKey, configuredKey] of cases) {
    const response = handleAdminPlaybook(
      new Request(`https://example.test${playbookPath}`),
      routeKey,
      configuredKey,
      PLAYBOOK_HTML,
    );
    assert.equal(response.status, 404, label);
    assert.equal(await response.text(), 'Not found', label);
    assert.equal(response.headers.get('cache-control'), 'no-store', label);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow', label);
  }
});

test('unsupported methods and HEAD never expose the playbook body', async () => {
  const post = handleAdminPlaybook(
    new Request(`https://example.test${playbookPath}`, { method: 'POST' }),
    validKey,
    validKey,
    PLAYBOOK_HTML,
  );
  const head = handleAdminPlaybook(
    new Request(`https://example.test${playbookPath}`, { method: 'HEAD' }),
    validKey,
    validKey,
    PLAYBOOK_HTML,
  );

  assert.equal(post.status, 404);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('generated playbook examples have no real-looking contact details', () => {
  assert.match(PLAYBOOK_HTML, /Sample company A/);
  assert.match(PLAYBOOK_HTML, /Sample company B/);
  assert.match(PLAYBOOK_HTML, /Sample company C/);
  assert.doesNotMatch(PLAYBOOK_HTML, /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/);
  assert.doesNotMatch(PLAYBOOK_HTML, /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/);
});
