// Web-only releases and the visual-file exemptions of the fast path. Run: node --test deploy/release/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPaths, isWebOnly } from '../lib/ci-github.mjs';
import { validateManifest } from '../lib/manifest.mjs';

test('purely visual files pass the fast path although their names contain a denied word', () => {
  for (const f of ['app/components/PremiumWallTile.tsx', 'app/components/premium-pass/PremiumBadge.tsx',
    'app/components/premium-pass/premium-pass.module.css',
    'tests/unit/components/premium-wall-tile.test.tsx']) assert.deepEqual(classifyPaths([f]), [], f);
});

test('money, access and data code needs a deliberate yes', () => {
  for (const f of ['app/components/premium-pass/PremiumCheckout.tsx', 'lib/access/check.ts', 'app/api/webhooks/stripe/route.ts',
    'prisma/schema.prisma', 'middleware.ts', 'deploy/serwerek/Dockerfile']) {
    assert.equal(classifyPaths([f]).length, 1, f);
    assert.equal(classifyPaths([f], { sensitiveReviewed: true }).length, 0, f);
  }
});

test('web-only: the whole diff stays inside the web app', () => {
  assert.equal(isWebOnly(['app/components/Footer.tsx', 'tests/unit/x.test.ts', 'docs/a.md', 'public/a.png']), true);
  assert.equal(isWebOnly(['app/components/Footer.tsx', 'lib/i18n/catalog/en.json']), false);
  assert.equal(isWebOnly([]), false);
});

const img = (repo, c) => ({ ref: `${repo}:t`, id: `sha256:${c.repeat(64)}` });
const web = (over = {}) => ({ schema: 'polutek-release-manifest/1', revision: 'a'.repeat(40), tag: 't', mode: 'web',
  images: { app: img('polutek-app', '1') }, gates: { local_ci: { source: 'github-actions', web_only: true } }, ...over });

test('validateManifest: a web release carries only the app image and needs the web-only CI verdict', () => {
  assert.deepEqual(validateManifest(web()), []);
  assert.match(validateManifest(web({ gates: {} })).join(), /web-only github-actions/);
  assert.match(validateManifest(web({ images: { app: img('polutek-app', '1'), worker: img('polutek-worker', '2') } })).join(), /must not carry image worker/);
  assert.match(validateManifest(web({ mode: 'full' })).join(), /image migrator missing/);
});
