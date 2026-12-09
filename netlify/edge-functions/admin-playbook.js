import { PLAYBOOK_HTML } from "./lib/playbook-html.js";

// The internal lead playbook, served at /admin/<ADMIN_DASH_KEY>/playbook.
// Gate: the key in the URL must equal the ADMIN_DASH_KEY environment variable
// (set it in Netlify > Site configuration > Environment variables). A wrong or
// missing key, or an unset variable, answers 404 so the page is not discoverable.
// Edit content/playbook/ship-playbook.html, then run `node scripts/build-playbook.mjs`.
const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

function keyMatches(given, expected) {
  if (!expected || expected.length < 16) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

export default async function adminPlaybook(request, context) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not found", { status: 404 });
  let key = "";
  try {
    key = decodeURIComponent(new URL(request.url).pathname.split("/")[2] ?? "");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!keyMatches(key, Deno.env.get("ADMIN_DASH_KEY"))) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const page =
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">' +
    "</head><body>" +
    PLAYBOOK_HTML +
    "</body></html>";
  return new Response(request.method === "HEAD" ? null : page, { headers: HEADERS });
}

export const config = {
  path: "/admin/:key/playbook",
  cache: "manual",
};
