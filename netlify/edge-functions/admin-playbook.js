import { createAdminPlaybookHandler } from './lib/admin-playbook.mjs';
import { PLAYBOOK_HTML } from './lib/playbook-html.mjs';

export default function adminPlaybook(request) {
  return createAdminPlaybookHandler({
    expectedKey: Deno.env.get('ADMIN_DASH_KEY'),
    html: PLAYBOOK_HTML,
  })(request);
}

export const config = {
  path: '/admin/:key/playbook',
  cache: 'manual',
};
