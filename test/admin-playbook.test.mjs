import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createAdminPlaybookHandler } from '../netlify/edge-functions/lib/admin-playbook.mjs';
import { PLAYBOOK_HTML } from '../netlify/edge-functions/lib/playbook-html.mjs';

const validKey = 'synthetic-only-test-key-123';
const route = (key = validKey, method = 'GET') => new Request(`https://example.test/admin/${key}/playbook`, { method });

test('unset key returns a cache-safe 404', async () => {
  const response = await createAdminPlaybookHandler({ expectedKey: undefined, html: PLAYBOOK_HTML })(route());
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(await response.text(), 'Not found');
});

test('wrong and too-short keys return the same 404 response', async () => {
  const handler = createAdminPlaybookHandler({ expectedKey: validKey, html: PLAYBOOK_HTML });
  const wrong = await handler(route('wrong-key'));
  const short = await handler(route('short'));
  assert.equal(wrong.status, 404);
  assert.equal(short.status, 404);
  assert.equal(await wrong.text(), await short.text());
});

test('correct key serves only the no-store, noindex synthetic page', async () => {
  const response = await createAdminPlaybookHandler({ expectedKey: validKey, html: PLAYBOOK_HTML })(route());
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(body, /Fictional sample only/);
  assert.match(body, /payment reconciliation/);
  assert.doesNotMatch(body, /@|(?:\+?\d[\d ()-]{7,}\d)/);
});

test('HEAD is supported without returning the page body', async () => {
  const response = await createAdminPlaybookHandler({ expectedKey: validKey, html: PLAYBOOK_HTML })(route(validKey, 'HEAD'));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');
});

test('other methods, malformed keys, and unrelated routes are not found', async () => {
  const handler = createAdminPlaybookHandler({ expectedKey: validKey, html: PLAYBOOK_HTML });
  assert.equal((await handler(route(validKey, 'POST'))).status, 404);
  assert.equal((await handler(new Request('https://example.test/admin/key/other'))).status, 404);
  assert.equal((await handler(new Request('https://example.test/admin/%2F/playbook'))).status, 404);
});

test('generated content matches the source and is not published as a static file', () => {
  const source = fs.readFileSync(new URL('../content/playbook/ship-playbook.html', import.meta.url), 'utf8');
  assert.equal(PLAYBOOK_HTML, source);
  assert.equal(fs.existsSync(new URL('../public/admin/', import.meta.url)), false);
  assert.match(source, /Fictional sample only/);
  assert.doesNotMatch(source, /https?:\/\/|@|(?:\+?\d[\d ()-]{7,}\d)/);
});
