// Unit tests for the release proof (K06-P5): manifest schema /2 (artifacts, gates, local CI) and the append-only,
// hash-chained ledger. Run: node --test deploy/release/test/*.test.mjs  (plain node:test, no dependencies, works on Windows too).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildArtifacts, localCiFacts, SCHEMA, validateManifest, validateProof } from '../lib/manifest.mjs';
import { canonical, entryHash, findRecorded, GENESIS, manifestFacts, nextEntry, verifyChain } from '../lib/ledger.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(here, '..', 'lib');
const REV = 'a'.repeat(40);
const TREE = 'e'.repeat(40);
const hex = (c) => c.repeat(64);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const KINDS = ['app', 'migrator', 'worker', 'collector'];

function v2Manifest(over = {}) {
  const images = Object.fromEntries(KINDS.map((k, i) => [k, { ref: `polutek-${k}:t1`, id: `sha256:${hex(String(i + 1))}` }]));
  const gate = { ok: true, exit_code: 0, log_sha256: hex('9'), log_bytes: 10 };
  const m = { schema: SCHEMA, tag: 't1', revision: REV, mode: 'full', created: '2026-12-01T10:00:00.000Z', images,
    gate, gates: { builder: { ok: true, exit_code: 0 }, local_ci: null },
    artifacts: buildArtifacts({ source: { archive_sha256: hex('a'), git_archive: REV, files: 3 },
      transfer: { sha256: hex('b'), compressed_bytes: 100 }, buildArgs: { sha256: hex('c') }, gate, images }) };
  return { ...m, ...over };
}

// ---------- manifest proof ----------

test('buildArtifacts: every artifact and image with its sha256, nothing invented', () => {
  const m = v2Manifest();
  assert.deepEqual(m.artifacts.map((a) => a.name), ['source.tar', 'images.tar.zst', 'build-args.public', 'gate.log',
    'image:app', 'image:collector', 'image:migrator', 'image:worker']);
  assert.equal(m.artifacts.find((a) => a.name === 'image:app').sha256, hex('1'));
  assert.deepEqual(buildArtifacts({ source: { archive_sha256: null }, images: {} }), [], 'missing facts are left out');
});

test('validateManifest /2: a complete proof passes; /1 manifests (built before) still pass', () => {
  assert.deepEqual(validateManifest(v2Manifest()), []);
  const v1 = { ...v2Manifest(), schema: 'polutek-release-manifest/1' };
  delete v1.artifacts; delete v1.gates;
  assert.deepEqual(validateManifest(v1), []);
  assert.match(validateManifest({ ...v2Manifest(), schema: 'polutek-release-manifest/9' }).join(), /unknown manifest schema/);
});

test('validateProof: failed gate, missing source hash, image hash that does not match the image id', () => {
  assert.match(validateProof(v2Manifest({ gates: { builder: { ok: false } } })).join(), /builder gate did not pass/);
  const noSrc = v2Manifest(); noSrc.artifacts = noSrc.artifacts.filter((a) => a.name !== 'source.tar');
  assert.match(validateProof(noSrc).join(), /artifact source\.tar missing/);
  const wrong = v2Manifest(); wrong.artifacts.find((a) => a.name === 'image:worker').sha256 = hex('f');
  assert.match(validateProof(wrong).join(), /image:worker does not match images\.worker\.id/);
  const bad = v2Manifest(); bad.artifacts[0].sha256 = 'xyz';
  assert.match(validateProof(bad).join(), /source\.tar has no sha256/);
  assert.match(validateProof(v2Manifest({ created: 'yesterday' })).join(), /created is not a timestamp/);
  assert.match(validateProof(v2Manifest({ gates: { builder: { ok: true }, local_ci: { ok: false } } })).join(), /local CI recorded but not passed/);
});

test('localCiFacts: only a passing, clean report on exactly the released tree counts', () => {
  const report = { ok: true, head: 'b'.repeat(40), tree: TREE, dirty: false, startedAt: 'x', options: { full: true, strict: false },
    results: [{ id: 'unit', status: 'PASS', durationMs: 5 }, { id: 'postgres', status: 'SKIP' }] };
  const ok = localCiFacts(report, { tree: TREE, reportSha256: hex('d') });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.facts.ok, true);
  assert.deepEqual(ok.facts.options, ['full']);
  assert.deepEqual(ok.facts.results, [{ id: 'unit', status: 'PASS' }, { id: 'postgres', status: 'SKIP' }]);
  assert.match(localCiFacts(report, { tree: 'f'.repeat(40) }).errors.join(), /ran on tree eeeeeeeeeeee, the release is tree ffffffffffff/);
  assert.match(localCiFacts({ ...report, dirty: true }, { tree: TREE }).errors.join(), /dirty/);
  assert.match(localCiFacts({ ...report, ok: false, failed: ['lint'] }, { tree: TREE }).errors.join(), /did not pass \(failed: lint\)/);
  assert.match(localCiFacts({ ...report, tree: undefined }, { tree: TREE }).errors.join(), /no tree hash/);
  assert.match(localCiFacts(null, { tree: TREE }).errors.join(), /not JSON/);
});

test('manifest.mjs create writes schema /2 with artifacts and gates (also local CI from the facts dir)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proof-create-'));
  try {
    const refs = Object.fromEntries(KINDS.map((k) => [k, `polutek-${k}:t1`]));
    const inspect = KINDS.map((k, i) => ({ Id: `sha256:${hex(String(i + 1))}`, RepoTags: [refs[k]], Config: { Labels: { 'org.opencontainers.image.revision': REV } } }));
    const facts = path.join(dir, 'facts'); mkdirSync(facts);
    const w = (f, v) => writeFileSync(path.join(facts, f), JSON.stringify(v));
    w('meta.json', { tag: 't1', revision: REV, mode: 'full', refs });
    w('inspect-builder.json', inspect); w('inspect-server.json', inspect);
    w('source.json', { files: 3, archive_sha256: hex('a'), git_archive: REV, tree: TREE });
    w('transfer.json', { sha256: hex('b'), compressed_bytes: 100 });
    w('gate.json', { cmd: 'npm ci', ok: true, exit_code: 0, seconds: 1, typecheck: true, log_sha256: hex('9'), log_bytes: 4 });
    // local CI facts come from `manifest.mjs local-ci` (same CLI as release-build.sh uses)
    const reportFile = path.join(dir, 'local-ci-last.json');
    writeFileSync(reportFile, JSON.stringify({ ok: true, head: REV, tree: TREE, dirty: false, results: [{ id: 'unit', status: 'PASS' }] }));
    let r = spawnSync('node', [path.join(lib, 'manifest.mjs'), 'local-ci', '--report', reportFile, '--tree', TREE, '--out', path.join(facts, 'local-ci.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const bad = spawnSync('node', [path.join(lib, 'manifest.mjs'), 'local-ci', '--report', reportFile, '--tree', 'f'.repeat(40), '--out', path.join(dir, 'x.json')], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /does not|ran on tree/);
    const out = path.join(dir, 'manifest.json');
    r = spawnSync('node', [path.join(lib, 'manifest.mjs'), 'create', '--facts', facts, '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const m = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(m.schema, SCHEMA);
    assert.equal(m.gates.builder.ok, true);
    assert.equal(m.gates.local_ci.ok, true);
    assert.equal(m.gates.local_ci.report_sha256, sha(readFileSync(reportFile)));
    assert.equal(m.artifacts.find((a) => a.name === 'source.tar').sha256, hex('a'));
    assert.deepEqual(validateManifest(m), []);
    assert.equal(readFileSync(`${out}.sha256`, 'utf8').split(' ')[0], sha(readFileSync(out)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------- ledger ----------

const chainOf = (...types) => {
  let text = '';
  types.forEach((type, i) => {
    const e = nextEntry(verifyChain(text), { type, ts: `2026-12-0${i + 1}T00:00:00Z`, tag: `t${i}`, manifest_sha256: hex(String(i)), images: { app: `sha256:${hex('1')}` } });
    text += `${JSON.stringify(e)}\n`;
  });
  return text;
};

test('canonical: key order does not change the hash', () => {
  assert.equal(canonical({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } }), canonical({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  const e = { schema: 's', seq: 1, type: 'build', prev: GENESIS };
  assert.equal(entryHash(e), entryHash({ prev: GENESIS, type: 'build', seq: 1, schema: 's', hash: 'ignored' }));
});

test('verifyChain: an intact chain passes; an empty ledger is valid with the genesis head', () => {
  const v = verifyChain(chainOf('build', 'deploy', 'rollback'));
  assert.equal(v.ok, true, v.errors.join());
  assert.equal(v.count, 3);
  assert.equal(v.entries[1].prev, v.entries[0].hash);
  assert.equal(v.entries[0].prev, GENESIS);
  assert.deepEqual(verifyChain(''), { ok: true, errors: [], entries: [], count: 0, head: GENESIS });
});

test('verifyChain: any edit, deletion, reordering or torn line is detected', () => {
  const lines = chainOf('build', 'build', 'deploy').trimEnd().split('\n');
  // edited content (hash left as it was)
  const edited = JSON.parse(lines[1]); edited.tag = 'other';
  assert.match(verifyChain([lines[0], JSON.stringify(edited), lines[2], ''].join('\n')).errors.join(), /line 2: hash does not match/);
  // edited content with a recomputed hash: the next line's prev no longer matches
  const resealed = { ...edited, hash: entryHash(edited) };
  assert.match(verifyChain([lines[0], JSON.stringify(resealed), lines[2], ''].join('\n')).errors.join(), /line 3: prev does not match/);
  // deleted line
  assert.match(verifyChain([lines[0], lines[2], ''].join('\n')).errors.join(), /line 2: seq 3/);
  // reordered
  assert.equal(verifyChain([lines[1], lines[0], lines[2], ''].join('\n')).ok, false);
  // torn last line / garbage
  assert.match(verifyChain(`${lines[0]}\n${lines[1].slice(0, 20)}`).errors.join(), /newline|not JSON/);
  assert.match(verifyChain(`${lines[0]}\nnot json\n`).errors.join(), /line 2: not JSON/);
});

test('nextEntry: refuses to extend a broken chain and unknown types', () => {
  assert.throws(() => nextEntry(verifyChain('garbage\n'), { type: 'build' }), /chain is broken/);
  assert.throws(() => nextEntry(verifyChain(''), { type: 'delete' }), /unknown entry type/);
});

test('findRecorded: same sha256, tag, commit and images, or a clear reason', () => {
  const bytes = Buffer.from(`${JSON.stringify(v2Manifest(), null, 2)}\n`);
  const facts = manifestFacts(bytes);
  assert.equal(facts.gates_ok, true);
  const chain = verifyChain(`${JSON.stringify(nextEntry(verifyChain(''), { type: 'build', ...facts }))}\n`);
  assert.equal(findRecorded(chain, facts).entry.seq, 1);
  const changed = manifestFacts(Buffer.from(bytes.toString().replace('"t1"', '"t1" ')));
  assert.match(findRecorded(chain, changed).error, /differs from the one recorded in ledger line 1/);
  assert.match(findRecorded(chain, { ...facts, manifest_sha256: hex('0'), tag: 'zz' }).error, /is not recorded in the ledger/);
  assert.match(findRecorded(chain, { ...facts, images: { app: 'sha256:x' } }).error, /different images/);
  // a deploy line for the manifest is not a record of the build
  const onlyDeploy = verifyChain(`${JSON.stringify(nextEntry(verifyChain(''), { type: 'deploy', ...facts }))}\n`);
  assert.match(findRecorded(onlyDeploy, facts).error, /not recorded/);
});

test('ledger.mjs CLI: append build (sidecar checked, no duplicates), deploy, verify; never rewrites a line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-cli-'));
  const L = path.join(dir, 'ledger.jsonl');
  const M = path.join(dir, 'manifest.json');
  const cli = (...a) => spawnSync('node', [path.join(lib, 'ledger.mjs'), ...a, '--ledger', L], { encoding: 'utf8' });
  try {
    const body = `${JSON.stringify(v2Manifest(), null, 2)}\n`;
    writeFileSync(M, body);
    writeFileSync(`${M}.sha256`, `${hex('0')}  manifest.json\n`);
    let r = cli('append', '--type', 'build', '--manifest', M);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /does not match its \.sha256 sidecar/);
    writeFileSync(`${M}.sha256`, `${sha(body)}  manifest.json\n`);
    r = cli('verify', '--manifest', M);
    assert.equal(r.status, 1, 'empty ledger: manifest not recorded');
    r = cli('append', '--type', 'build', '--manifest', M);
    assert.equal(r.status, 0, r.stderr);
    const first = readFileSync(L, 'utf8');
    r = cli('append', '--type', 'build', '--manifest', M);
    assert.match(r.stdout, /"already":1/);
    r = cli('append', '--type', 'deploy', '--manifest', M, '--image', 'polutek-app:t1');
    assert.equal(r.status, 0, r.stderr);
    const text = readFileSync(L, 'utf8');
    assert.ok(text.startsWith(first), 'earlier lines are never rewritten');
    assert.equal(text.trimEnd().split('\n').length, 2);
    r = cli('verify', '--manifest', M);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /"recorded":\{"seq":1,"type":"build"/);
    // a changed manifest with a matching new sidecar still fails: the ledger remembers the original
    const forged = body.replace('"t1"', '"t1"  ');
    writeFileSync(M, forged); writeFileSync(`${M}.sha256`, `${sha(forged)}  manifest.json\n`);
    r = cli('verify', '--manifest', M);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /differs from the one recorded/);
    // a tampered ledger fails verify and refuses appends
    writeFileSync(L, text.replace('"type":"deploy"', '"type":"rollback"'));
    assert.equal(cli('verify').status, 1);
    assert.match(cli('append', '--type', 'rollback', '--image', 'x:y').stderr, /chain is broken/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
