#!/usr/bin/env node
// Release manifest: what was built, from what, where, and the exact image IDs that must be present on the server.
// No dependencies (Node 22). Used by release-build.sh (create) and release-deploy.sh (verify / env).
//
//   create --facts DIR --out FILE     build manifest.json (+ FILE.sha256) from the facts collected by release-build.sh;
//                                     fails if an image ID or revision label differs between the builder and this server
//   verify --manifest FILE            sidecar sha256 matches, every image exists locally with the recorded ID and labels
//   env    --manifest FILE            print APP_IMAGE=... lines (validated refs) for release-deploy.sh
//   local-ci --report F --tree T --out F   summary of a local CI report bound to git tree T
//   (ci-gate also accepts a `source: github-actions` report, deploy/release/lib/ci-github.mjs; it then needs --repo and --sha)
//   ci-gate --report F --tree T --out-dir D --allow-no-ci 0|1 --reason R --by U --strict 0|1
//                                     release-build.sh (K06-P7): valid report -> D/local-ci.json, or the recorded
//                                     emergency exception -> D/override.json, otherwise exit 1 (nothing built)
// The manifest's sha256 is also recorded in the append-only ledger (lib/ledger.mjs), checked by release-deploy.sh.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { githubCiFacts, SOURCE as GITHUB_CI_SOURCE } from './ci-github.mjs';

// /2 (K06-P5) adds the release proof: `artifacts` (sha256 of every artifact and image) and `gates` (result of the
// builder gate and, when given, of local CI). /1 manifests (built before) still verify, deploy and roll back.
export const SCHEMA = 'polutek-release-manifest/2';
export const SCHEMAS = Object.freeze(['polutek-release-manifest/1', SCHEMA]);
export const KINDS = Object.freeze({
  app: { repo: 'polutek-app', target: 'runner', envVar: 'APP_IMAGE' },
  migrator: { repo: 'polutek-migrator', target: 'migrator', envVar: 'MIGRATOR_IMAGE' },
  worker: { repo: 'polutek-worker', target: 'worker', envVar: 'ENCODER_IMAGE' },
  collector: { repo: 'polutek-collector', target: 'collector', envVar: 'COLLECTOR_IMAGE' },
});
// Optional images: checked when the manifest has them, not required (manifests built before K06-P6 have no panel).
// admin = the admin panel (apps/admin, deploy/serwerek/Dockerfile.admin), started by release-deploy.sh through
// deploy-admin.sh (same state files .current-admin-image / .previous-admin-image as a manual panel deploy).
export const OPTIONAL_KINDS = Object.freeze({
  admin: { repo: 'polutek-admin', target: 'admin', envVar: 'ADMIN_IMAGE' },
});
export const PROBE_KINDS =Object.freeze({ probe: { repo: 'release-probe', target: '-', envVar: 'PROBE_IMAGE' } });
export const REVISION_LABEL = 'org.opencontainers.image.revision';
const REF_RE = /^[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9._-]+$/;
const ID_RE = /^sha256:[a-f0-9]{64}$/;
const SHA_RE = /^[a-f0-9]{40}$/;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Canonical bytes of a manifest (stable key order not needed: we hash the exact file we wrote). */
export function serialize(manifest) { return `${JSON.stringify(manifest, null, 2)}\n`; }

/** Compare what the builder reported with what `docker image inspect` says on this server, per image ref. */
export function compareImages({ refs, builder, local, sha }) {
  const byRef = (list) => {
    const m = new Map();
    for (const img of list) for (const t of img.RepoTags || []) m.set(t, img);
    return m;
  };
  const b = byRef(builder);
  const l = byRef(local);
  const images = {};
  const errors = [];
  for (const [kind, ref] of Object.entries(refs)) {
    const bi = b.get(ref);
    const li = l.get(ref);
    if (!bi) { errors.push(`${kind}: ${ref} missing on the builder`); continue; }
    if (!li) { errors.push(`${kind}: ${ref} missing on this server after load`); continue; }
    if (!ID_RE.test(bi.Id)) errors.push(`${kind}: invalid builder image id`);
    if (bi.Id !== li.Id) errors.push(`${kind}: image id differs (builder ${bi.Id}, server ${li.Id})`);
    const rev = li.Config?.Labels?.[REVISION_LABEL];
    if (rev !== sha) errors.push(`${kind}: revision label ${rev || '(none)'} != ${sha}`);
    images[kind] = { ref, id: li.Id, size: li.Size ?? null, created: li.Created ?? null,
      labels: li.Config?.Labels || {}, rootfs_layers: (li.RootFS?.Layers || []).length };
  }
  return { images, errors };
}

const kindsFor = (mode) => (mode === 'probe' ? PROBE_KINDS : mode === 'web' ? { app: KINDS.app } : KINDS);

export function validateManifest(m) {
  const errors = [];
  if (!SCHEMAS.includes(m?.schema)) errors.push('unknown manifest schema');
  if (!SHA_RE.test(m?.revision || '')) errors.push('revision must be a full 40-char git sha');
  if (!/^[A-Za-z0-9._-]+$/.test(m?.tag || '')) errors.push('bad tag');
  const kinds = kindsFor(m?.mode);
  // A web-only release ships the app image alone; only the server-verified fast path may make one.
  if (m?.mode === 'web') {
    for (const kind of Object.keys(m.images || {})) if (kind !== 'app') errors.push(`web release must not carry image ${kind}`);
    if (m.gates?.local_ci?.source !== GITHUB_CI_SOURCE || m.gates.local_ci.web_only !== true) errors.push('web release needs a web-only github-actions CI verdict');
  }
  for (const kind of Object.keys(kinds)) {
    const img = m?.images?.[kind];
    if (!img) { errors.push(`image ${kind} missing`); continue; }
    if (!REF_RE.test(img.ref || '')) errors.push(`image ${kind}: bad ref`);
    if (!ID_RE.test(img.id || '')) errors.push(`image ${kind}: bad id`);
  }
  if (m?.mode !== 'probe' && m?.mode !== 'web') {
    for (const [kind, k] of Object.entries(OPTIONAL_KINDS)) {
      const img = m?.images?.[kind];
      if (!img) continue;
      if (!REF_RE.test(img.ref || '') || !img.ref.startsWith(`${k.repo}:`)) errors.push(`image ${kind}: bad ref`);
      if (!ID_RE.test(img.id || '')) errors.push(`image ${kind}: bad id`);
    }
  }
  if (m?.schema === SCHEMA) errors.push(...validateProof(m));
  return errors;
}

// ---------- release proof (schema /2) ----------

const HEX64 = /^[a-f0-9]{64}$/;

/**
 * Flat list of every artifact of the release with its sha256: the source archive (git archive of the commit), the
 * compressed image stream that crossed the network, the public build args, the gate log and each image (its ID is
 * the sha256 of the image config, i.e. a content hash). Missing facts are left out, never invented.
 */
export function buildArtifacts({ source, transfer, buildArgs, gate, images }) {
  const list = [];
  if (source?.archive_sha256) list.push({ name: 'source.tar', what: `git archive ${source.git_archive || ''}`.trim(), sha256: source.archive_sha256, files: source.files ?? null });
  if (transfer?.sha256) list.push({ name: 'images.tar.zst', what: 'docker save | zstd (as sent and as received)', sha256: transfer.sha256, bytes: transfer.compressed_bytes ?? null });
  if (buildArgs?.sha256) list.push({ name: 'build-args.public', what: 'public NEXT_PUBLIC_* build args', sha256: buildArgs.sha256 });
  if (gate?.log_sha256) list.push({ name: 'gate.log', what: 'builder gate output', sha256: gate.log_sha256, bytes: gate.log_bytes ?? null });
  for (const [kind, img] of Object.entries(images || {}).sort(([a], [b]) => a.localeCompare(b))) {
    list.push({ name: `image:${kind}`, what: img.ref, sha256: String(img.id || '').replace(/^sha256:/, '') });
  }
  return list;
}

// Gates of scripts/ops/local-ci.mjs that a release report must have run and PASSED (K06-P7). The other gates may be
// SKIP only for a reason outside the code: no Docker / network / ffmpeg (skipKind "env") or not selected by the mode
// (build, admin-build without --build). Those SKIPs are listed in the manifest (`skipped`). strict: every gate PASS.
export const RELEASE_CI_GATES = Object.freeze(['prisma', 'ci-parity', 'migrations', 'unit', 'typecheck', 'typecheck-all',
  'lint', 'architecture', 'hotspots', 'strict-escapes', 'env']);

/**
 * Summary of a local CI report (scripts/ops/local-ci.mjs, .claude/local-ci-last.json) bound to the released commit.
 * `tree` is the git tree of the released commit: the report counts only when it was made on exactly that content
 * (squash merge = new commit, same tree), on a clean worktree, passed, was not narrowed (--only / --skip) and every
 * release gate (RELEASE_CI_GATES; with `strict` every gate) has PASS. No gate may be FAIL or SKIP after a failed dependency.
 */
export function localCiFacts(report, { tree, reportSha256, strict = false }) {
  const errors = [];
  if (!report || typeof report !== 'object') return { facts: null, errors: ['local CI report is not JSON'] };
  if (report.ok !== true) errors.push(`local CI did not pass (failed: ${(report.failed || []).join(', ') || '?'})`);
  if (report.dirty) errors.push('local CI ran on a dirty worktree');
  if (!report.tree) errors.push('local CI report has no tree hash (made by an older local-ci.mjs)');
  else if (report.tree !== tree) errors.push(`local CI ran on tree ${String(report.tree).slice(0, 12)}, the release is tree ${String(tree).slice(0, 12)}`);
  const results = Array.isArray(report.results) ? report.results : [];
  const narrowed = ['only', 'skip'].filter((k) => Array.isArray(report.options?.[k]) && report.options[k].length);
  if (narrowed.length) errors.push(`local CI run was narrowed (--${narrowed.join(', --')}): a release needs the whole set of gates`);
  const failed = results.filter((r) => r.status === 'FAIL').map((r) => r.id);
  if (failed.length) errors.push(`local CI gates FAILED: ${failed.join(', ')}`);
  const depSkips = results.filter((r) => r.status === 'SKIP' && r.skipKind === 'dep').map((r) => r.id);
  if (depSkips.length) errors.push(`local CI gates not run after a failed dependency: ${depSkips.join(', ')}`);
  const byId = new Map(results.map((r) => [r.id, r]));
  const required = strict ? results.map((r) => r.id) : RELEASE_CI_GATES;
  const notPass = required.filter((id) => byId.get(id)?.status !== 'PASS' && !failed.includes(id) && !depSkips.includes(id));
  if (notPass.length) errors.push(`local CI gates without PASS: ${notPass.map((id) => `${id} (${byId.get(id)?.status || 'missing'})`).join(', ')}`);
  const facts = {
    ok: errors.length === 0,
    head: report.head ?? null,
    tree: report.tree ?? null,
    started_at: report.startedAt ?? null,
    report_sha256: reportSha256,
    strict: strict === true,
    options: report.options ? Object.keys(report.options).filter((k) => report.options[k] === true).sort() : [],
    results: results.map((r) => ({ id: r.id, status: r.status })),
    skipped: results.filter((r) => r.status === 'SKIP').map((r) => r.id),
  };
  return { facts, errors };
}

/**
 * Emergency exception (RB_ALLOW_NO_CI=1): a release built without a valid local CI report. Recorded in the manifest
 * (`override`) and, through it, in the ledger entry; release-deploy.sh --check shows it. The reason is mandatory.
 */
export function noCiOverride({ reason, at = new Date().toISOString(), by = null, report = null }) {
  const text = String(reason ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (text.length < 10) return { error: 'RB_ALLOW_NO_CI=1 needs RB_NO_CI_REASON with a real reason (at least 10 characters)' };
  return { override: { kind: 'no_local_ci', reason: text.slice(0, 300), at, by: by || null, report_error: report ? String(report).slice(0, 300) : null } };
}

/** Rules for the proof of a /2 manifest; a full release must have passed its builder gate. */
export function validateProof(m) {
  const errors = [];
  if (Number.isNaN(Date.parse(m?.created || ''))) errors.push('proof: created is not a timestamp');
  const arts = Array.isArray(m?.artifacts) ? m.artifacts : null;
  if (!arts) return [...errors, 'proof: artifacts missing'];
  for (const a of arts) if (!HEX64.test(a?.sha256 || '')) errors.push(`proof: artifact ${a?.name || '?'} has no sha256`);
  const byName = new Map(arts.map((a) => [a.name, a]));
  for (const [kind, img] of Object.entries(m?.images || {})) {
    const a = byName.get(`image:${kind}`);
    if (!a) errors.push(`proof: artifact image:${kind} missing`);
    else if (`sha256:${a.sha256}` !== img.id) errors.push(`proof: artifact image:${kind} does not match images.${kind}.id`);
  }
  if (m?.mode !== 'probe') {
    for (const n of ['source.tar', 'images.tar.zst']) if (!byName.has(n)) errors.push(`proof: artifact ${n} missing`);
    if (m?.gates?.builder?.ok !== true) errors.push('proof: builder gate did not pass');
    if (m?.gates?.local_ci && m.gates.local_ci.ok !== true) errors.push('proof: local CI recorded but not passed');
  }
  if (m?.override != null) {
    const o = m.override;
    if (o?.kind !== 'no_local_ci' || !String(o?.reason || '').trim() || Number.isNaN(Date.parse(o?.at || ''))) {
      errors.push('proof: override must have kind no_local_ci, a reason and a time');
    }
    if (m?.gates?.local_ci) errors.push('proof: override recorded although local CI is recorded too');
  }
  return errors;
}

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

function dockerInspect(refs) {
  try {
    return JSON.parse(execFileSync('docker', ['image', 'inspect', ...refs], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (e) {
    // inspect exits 1 when any ref is missing but still prints the ones it found
    const out = e.stdout ? String(e.stdout) : '';
    return out.trim().startsWith('[') ? JSON.parse(out) : [];
  }
}

function loadVerified(file) {
  const raw = readFileSync(file);
  const side = `${file}.sha256`;
  if (!existsSync(side)) throw new Error(`missing ${path.basename(side)}`);
  const expected = readFileSync(side, 'utf8').trim().split(/\s+/)[0];
  if (expected !== sha256(raw)) throw new Error('manifest checksum mismatch (file changed after the build)');
  const m = JSON.parse(raw.toString('utf8'));
  const errors = validateManifest(m);
  if (errors.length) throw new Error(errors.join('; '));
  return m;
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1];
  return o;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = parseArgs(rest);
  if (cmd === 'create') {
    const f = (n) => path.join(a.facts, n);
    const meta = readJson(f('meta.json'));
    const refs = meta.refs;
    const { images, errors } = compareImages({ refs, builder: readJson(f('inspect-builder.json'), []),
      local: readJson(f('inspect-server.json'), []), sha: meta.revision });
    if (errors.length) throw new Error(`images do not match:\n  ${errors.join('\n  ')}`);
    const source = readJson(f('source.json'), null);
    const buildArgs = readJson(f('build-args.json'), null);
    const gate = readJson(f('gate.json'), null);
    const transfer = readJson(f('transfer.json'), null);
    const manifest = {
      schema: SCHEMA,
      tag: meta.tag,
      revision: meta.revision,
      mode: meta.mode,
      created: new Date().toISOString(),
      source,
      build_args: buildArgs,
      builder: readJson(f('builder.json'), null),
      versions: readJson(f('versions.json'), null),
      gate,
      transfer,
      timings_s: readJson(f('timings.json'), null),
      cost: readJson(f('cost.json'), null),
      images,
      // Release proof (K06-P5): what passed before the images were built, and the sha256 of everything shipped.
      gates: {
        builder: gate ? { ok: gate.ok === true, exit_code: gate.exit_code ?? (gate.ok ? 0 : null), typecheck: gate.typecheck ?? false,
          seconds: gate.seconds ?? null, cmd: gate.cmd ?? null, log_sha256: gate.log_sha256 ?? null } : null,
        local_ci: readJson(f('local-ci.json'), null),
      },
      // K06-P7: emergency release without a valid local CI report (RB_ALLOW_NO_CI=1): who, when, why. null = none.
      override: readJson(f('override.json'), null),
      artifacts: buildArtifacts({ source, transfer, buildArgs, gate, images }),
    };
    const errs = validateManifest(manifest);
    if (errs.length) throw new Error(errs.join('; '));
    const body = serialize(manifest);
    writeFileSync(a.out, body, { mode: 0o644, flag: 'wx' });
    writeFileSync(`${a.out}.sha256`, `${sha256(Buffer.from(body))}  ${path.basename(a.out)}\n`, { mode: 0o644, flag: 'wx' });
    process.stdout.write(`${sha256(Buffer.from(body))}\n`);
    return;
  }
  if (cmd === 'verify') {
    const m = loadVerified(a.manifest);
    const refs = Object.fromEntries(Object.entries(m.images).map(([k, v]) => [k, v.ref]));
    const local = dockerInspect(Object.values(refs));
    const errors = [];
    for (const [kind, img] of Object.entries(m.images)) {
      const li = local.find((x) => (x.RepoTags || []).includes(img.ref));
      if (!li) { errors.push(`${kind}: ${img.ref} not present locally`); continue; }
      if (li.Id !== img.id) errors.push(`${kind}: ${img.ref} has id ${li.Id}, manifest says ${img.id}`);
      if (li.Config?.Labels?.[REVISION_LABEL] !== m.revision) errors.push(`${kind}: revision label mismatch`);
    }
    if (errors.length) throw new Error(errors.join('; '));
    process.stdout.write(`${JSON.stringify({ ok: true, tag: m.tag, revision: m.revision })}\n`);
    return;
  }
  if (cmd === 'local-ci') {
    // release-build.sh: RB_CI_REPORT -> facts/local-ci.json, or exit 1 when the report does not cover this release.
    const raw = readFileSync(a.report);
    let report = null;
    try { report = JSON.parse(raw.toString('utf8')); } catch { /* reported below */ }
    const { facts, errors } = localCiFacts(report, { tree: a.tree, reportSha256: sha256(raw) });
    if (errors.length) throw new Error(`local CI report ${a.report}: ${errors.join('; ')}`);
    writeFileSync(a.out, `${JSON.stringify(facts)}\n`, { mode: 0o644 });
    process.stdout.write(`${JSON.stringify({ ok: true, results: facts.results.length, report_sha256: facts.report_sha256 })}\n`);
    return;
  }
  if (cmd === 'ci-gate') {
    // release-build.sh (K06-P7): a full release needs a valid local CI report (--report) for exactly --tree, or the
    // recorded emergency exception (--allow-no-ci 1 --reason TEXT). Writes local-ci.json or override.json to --out-dir.
    const strict = a.strict === '1';
    let reportError = null;
    if (a.report) {
      if (!existsSync(a.report)) reportError = `cannot read ${a.report}`;
      else {
        const raw = readFileSync(a.report);
        let report = null;
        try { report = JSON.parse(raw.toString('utf8')); } catch { /* reported by localCiFacts */ }
        let facts; let errors; const fast = report && typeof report === 'object' && report.source !== undefined;
        if (fast) {
          // The normal way: the green GitHub Actions run of exactly this content. Any other `source` is refused.
          if (report.source !== GITHUB_CI_SOURCE) { facts = null; errors = [`unknown CI report source '${String(report.source).slice(0, 40)}'`]; }
          else {
            // The server computes base..release itself from its own copy of the repo; the report's claim must match it.
            const repo = a.repo; const base = String(report.diff?.base || '');
            const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
            let diffFiles = null; let baseIsAncestor = false; let runHeadTree = null;
            // A pull request run counts only when its head commit has the released tree (refs/pull/* are in the mirror).
            const runHead = String(report.run?.head_sha || '');
            if (/^[0-9a-f]{40}$/.test(runHead) && repo) { try { runHeadTree = git('rev-parse', '--verify', `${runHead}^{tree}`).trim(); } catch { runHeadTree = null; } }
            try {
              if (/^[0-9a-f]{40}$/.test(base) && repo && a.sha) {
                try { git('merge-base', '--is-ancestor', base, a.sha); baseIsAncestor = true; } catch { baseIsAncestor = false; }
                if (baseIsAncestor) diffFiles = git('diff', '--name-only', '--no-renames', '-z', base, a.sha).split('\0').filter(Boolean);
              }
            } catch { diffFiles = null; }
            ({ facts, errors } = githubCiFacts(report, { sha: a.sha, tree: a.tree, reportSha256: sha256(raw), diffFiles, baseIsAncestor, runHeadTree }));
          }
        } else ({ facts, errors } = localCiFacts(report, { tree: a.tree, reportSha256: sha256(raw), strict }));
        if (!errors.length) {
          writeFileSync(path.join(a['out-dir'], 'local-ci.json'), `${JSON.stringify(facts)}\n`, { mode: 0o644 });
          process.stdout.write(`${JSON.stringify({ ok: true, local_ci: { source: facts.source ?? 'local-ci', report: a.report, results: facts.results.length, skipped: facts.skipped, report_sha256: facts.report_sha256, run: facts.run?.url } })}\n`);
          return;
        }
        reportError = `${fast ? 'CI' : 'local CI'} report ${a.report}: ${errors.join('; ')}`;
      }
    } else reportError = 'no local CI report (RB_CI_REPORT)';
    if (a['allow-no-ci'] !== '1') {
      throw new Error(`${reportError}. A release needs a passing local CI report on exactly this tree; emergency only: RB_ALLOW_NO_CI=1 RB_NO_CI_REASON="<why>"`);
    }
    const { override, error } = noCiOverride({ reason: a.reason, by: a.by, report: reportError });
    if (error) throw new Error(error);
    writeFileSync(path.join(a['out-dir'], 'override.json'), `${JSON.stringify(override)}\n`, { mode: 0o644 });
    process.stdout.write(`${JSON.stringify({ ok: true, override })}\n`);
    return;
  }
  if (cmd === 'env') {
    const m = loadVerified(a.manifest);
    const kinds = kindsFor(m.mode);
    const lines = [`RELEASE_TAG=${m.tag}`, `RELEASE_REVISION=${m.revision}`];
    for (const [kind, k] of Object.entries(kinds)) lines.push(`${k.envVar}=${m.images[kind].ref}`);
    if (m.mode !== 'probe') for (const [kind, k] of Object.entries(OPTIONAL_KINDS)) if (m.images[kind]) lines.push(`${k.envVar}=${m.images[kind].ref}`);
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  }
  throw new Error(`unknown command '${cmd || ''}'`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { main(); } catch (e) { process.stderr.write(`[manifest] ERROR: ${e.message}\n`); process.exit(1); }
}
