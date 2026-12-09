import test from 'node:test';
import assert from 'node:assert/strict';
import { handler } from '../netlify/functions/playbook.mjs';

const key = 'ab'.repeat(24);
const request = value => ({ queryStringParameters: value ? { key: value } : {} });

test('playbook route fails closed when the access key is not configured', async () => {
  delete process.env.PLAYBOOK_ACCESS_KEY;
  const response = await handler(request(key));
  assert.equal(response.statusCode, 404);
  assert.equal(response.headers['Cache-Control'], 'no-store');
});

test('playbook route returns the same not-found response for a wrong key', async () => {
  process.env.PLAYBOOK_ACCESS_KEY = key;
  const response = await handler(request('cd'.repeat(24)));
  assert.equal(response.statusCode, 404);
  assert.equal(response.body, 'Not found');
});

test('playbook route serves the noindex page only for the configured key', async () => {
  process.env.PLAYBOOK_ACCESS_KEY = key;
  const response = await handler(request(key));
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['X-Robots-Tag'], /noindex/);
  assert.match(response.body, /Ship It With AI lead playbook/);
  assert.match(response.body, /Almost Family, LLC/);
  assert.match(response.body, /five-minute voice dictation/i);
});
