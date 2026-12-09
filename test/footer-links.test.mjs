import assert from 'node:assert/strict';
import test from 'node:test';
import { APPROVED_FAMILY_HOSTS, familyHostsFromFooter } from '../scripts/footer-links.mjs';

test('footer host extraction supports attributes before href', () => {
  const footer = `
    <div class="wrap footer-family">
      <a target="_blank" href="https://heartofcolumbus.shop/?utm_source=shipitwithai">Heart</a>
      <a rel="noopener" target="_blank" href="https://kawaiikatz.heartofcolumbus.shop/?utm_source=shipitwithai">Kawaii Katz</a>
      <a href="https://legalleafmarket.shop/?utm_source=shipitwithai" target="_blank" rel="noopener">Legal Leaf</a>
    </div>`;
  assert.deepEqual(familyHostsFromFooter(footer), APPROVED_FAMILY_HOSTS);
});
