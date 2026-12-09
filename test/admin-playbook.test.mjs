import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import adminPlaybook from "../netlify/edge-functions/admin-playbook.js";

const originalDeno = globalThis.Deno;
const configuredKey = "a".repeat(16);

function configureKey(value) {
  globalThis.Deno = {
    env: {
      get(name) {
        return name === "ADMIN_DASH_KEY" ? value : undefined;
      },
    },
  };
}

function request(path = `/admin/${configuredKey}/playbook`, method = "GET") {
  return new Request(`https://example.test${path}`, { method });
}

afterEach(() => {
  if (originalDeno === undefined) delete globalThis.Deno;
  else globalThis.Deno = originalDeno;
});

test("admin playbook is not found when its access key is unset or too short", async () => {
  for (const value of [undefined, "short"]) {
    configureKey(value);
    const response = await adminPlaybook(request(), {});
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("x-robots-tag"), /noindex/);
  }
});

test("admin playbook rejects a wrong key without serving the page", async () => {
  configureKey(configuredKey);
  const response = await adminPlaybook(request(`/admin/${"b".repeat(16)}/playbook`), {});
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "Not found");
});

test("admin playbook serves no-store content only for the configured key", async () => {
  configureKey(configuredKey);
  const response = await adminPlaybook(request(), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(await response.text(), /Almost Family, LLC/);
});

test("admin playbook supports HEAD without returning page content", async () => {
  configureKey(configuredKey);
  const response = await adminPlaybook(request(undefined, "HEAD"), {});
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});
