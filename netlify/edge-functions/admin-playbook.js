import { PLAYBOOK_HTML } from './lib/playbook-html.mjs';
import { handleAdminPlaybook } from './lib/admin-playbook-response.mjs';

export default function adminPlaybook(request, context) {
  return handleAdminPlaybook(
    request,
    context.params?.key,
    Netlify.env.get('ADMIN_DASH_KEY'),
    PLAYBOOK_HTML,
  );
}

export const config = {
  path: '/admin/:key/playbook',
};
