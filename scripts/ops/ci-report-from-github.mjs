#!/usr/bin/env node
// Fast release path: writes the CI report for a release from the GREEN GitHub Actions run of the merged commit
// (instead of a local CI run, ~15 min). It is a report of its own kind (`source: "github-actions"`), never a forged local-ci
// report, and it REFUSES to write anything unless every rule holds (rules and their one implementation:
// deploy/release/lib/ci-github.mjs; the server checks them again in release-build.sh before a single machine is created):
//   - the CI run is the push run of main for exactly the release commit, and concluded success;
//   - the jobs static, unit, postgres, actionlint each concluded success;
//   - the diff running-revision..release touches nothing outside the allowlist (no prisma/migrations, payments, auth, access,
//     encoder, hls, deploy, scripts, workers; package.json / lock only with --owner-approved-deps).
//
//   node scripts/ops/ci-report-from-github.mjs --sha <release commit> --base <revision running in production> [--out FILE]
//        [--owner-approved-deps]
//   then: scp FILE serwerek:/opt/serwerek/releases/ci-reports/<tree>.json   (the path is printed)
// Needs `gh` (authenticated) and a git clone that has both commits. Docs: docs/operations/RELEASE-PROCESS.md, "Szybka sciezka".
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildGithubCiReport, WORKFLOW } from '../../deploy/release/lib/ci-github.mjs';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

export function parseArgs(argv) {
  const out = { ownerApprovedDeps: false };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--owner-approved-deps') out.ownerApprovedDeps = true;
    else if (k === '--sha' || k === '--base' || k === '--out') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) throw new Error(`${k} needs a value`);
      out[k.slice(2)] = v; i += 1;
    } else throw new Error(`unknown argument ${k}`);
  }
  if (!out.sha) throw new Error('--sha <release commit> is required');
  if (!out.base) throw new Error('--base <revision running in production> is required');
  return out;
}

/** exec(cmd, args) -> stdout; injectable so the refusal rules can be tested without git, gh or a network. */
export function generate({ sha, base, ownerApprovedDeps = false }, exec = run) {
  const git = (...a) => exec('git', a).trim();
  const fullSha = git('rev-parse', '--verify', `${sha}^{commit}`);
  const fullBase = git('rev-parse', '--verify', `${base}^{commit}`);
  const tree = git('rev-parse', '--verify', `${fullSha}^{tree}`);
  let baseIsAncestor = false;
  try { exec('git', ['merge-base', '--is-ancestor', fullBase, fullSha]); baseIsAncestor = true; } catch { baseIsAncestor = false; }
  const files = baseIsAncestor ? exec('git', ['diff', '--name-only', '--no-renames', '-z', fullBase, fullSha]).split('\0').filter(Boolean) : null;

  const repo = exec('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']).trim();
  const runs = JSON.parse(exec('gh', ['api', `repos/${repo}/actions/runs?head_sha=${fullSha}&event=push&branch=main&per_page=30`])).workflow_runs || [];
  const ci = runs.filter((r) => r.name === WORKFLOW && r.head_sha === fullSha).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  let jobs = [];
  if (ci) jobs = JSON.parse(exec('gh', ['api', `repos/${repo}/actions/runs/${ci.id}/jobs?per_page=100`])).jobs || [];
  const runFacts = ci && { id: ci.id, url: ci.html_url, workflow: ci.name, event: ci.event, branch: ci.head_branch, head_sha: ci.head_sha, status: ci.status, conclusion: ci.conclusion };
  const result = buildGithubCiReport({ sha: fullSha, tree, base: fullBase, baseIsAncestor, run: runFacts, jobs, files, ownerApprovedDeps });
  return { ...result, tree, sha: fullSha };
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(2); }
  let res;
  try { res = generate(args); } catch (e) { process.stderr.write(`ci-report-from-github: ${e.message}\n`); process.exit(1); }
  if (!res.ok) {
    process.stderr.write(`REFUSED: no fast-path CI report written. Use the full path (local CI) for this release.\n${res.errors.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
  }
  const out = path.resolve(args.out || `.claude/ci-github-${res.tree}.json`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(res.report, null, 2)}\n`);
  process.stdout.write(`OK: ${out}\n  run ${res.report.run.url}\n  ${res.report.diff.files.length} changed file(s) since ${res.report.base.slice(0, 8)}, all on the allowlist\n  upload as: /opt/serwerek/releases/ci-reports/${res.tree}.json\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
