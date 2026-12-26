#!/usr/bin/env node
// Writes the CI report for a release from the GREEN GitHub Actions run of exactly the released content. It is a report of its own
// kind (`source: "github-actions"`), never a forged local-ci report, and it REFUSES to write anything unless every rule holds
// (one implementation: deploy/release/lib/ci-github.mjs; the server checks again before a single machine is created):
//   - the run is the push run of main for the release commit, or (--pr-head) the run of the pull request whose head has the
//     same git tree, and it concluded success, with the jobs static, unit, postgres, actionlint each green;
//   - payments, sign-in, access, database, video and infra changes only with --sensitive-reviewed, package-lock.json only with
//     --owner-approved-deps. Everything else passes without a question.
//
//   node scripts/ops/ci-report-from-github.mjs --sha <release commit> --base <revision running in production> [--out FILE]
//        [--pr-head <head commit of the merged PR>] [--sensitive-reviewed] [--owner-approved-deps]
//   ... --plan   only says what the diff needs (exit 1 = needs a flag, 3 = nothing to release); no CI lookup, writes nothing
//   then: scp FILE serwerek:/opt/serwerek/releases/ci-reports/<tree>.json   (the path is printed)
// Normally called by scripts/ops/ship.sh. Needs `gh` and a git clone that has the commits. Docs: RELEASE-PROCESS.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildGithubCiReport, classifyPaths, isToolingOnly, isWebOnly, WORKFLOW } from '../../deploy/release/lib/ci-github.mjs';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

export function parseArgs(argv) {
  const out = { ownerApprovedDeps: false, sensitiveReviewed: false, plan: false };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--owner-approved-deps') out.ownerApprovedDeps = true;
    else if (k === '--sensitive-reviewed') out.sensitiveReviewed = true;
    else if (k === '--plan') out.plan = true;
    else if (k === '--sha' || k === '--base' || k === '--out' || k === '--pr-head') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) throw new Error(`${k} needs a value`);
      out[k === '--pr-head' ? 'prHead' : k.slice(2)] = v; i += 1;
    } else throw new Error(`unknown argument ${k}`);
  }
  if (!out.sha) throw new Error('--sha <release commit> is required');
  if (!out.base) throw new Error('--base <revision running in production> is required');
  return out;
}

/** What the release changes, from git alone. */
function releaseDiff({ sha, base }, exec) {
  const git = (...a) => exec('git', a).trim();
  const fullSha = git('rev-parse', '--verify', `${sha}^{commit}`);
  const fullBase = git('rev-parse', '--verify', `${base}^{commit}`);
  let baseIsAncestor = false;
  try { exec('git', ['merge-base', '--is-ancestor', fullBase, fullSha]); baseIsAncestor = true; } catch { baseIsAncestor = false; }
  const files = baseIsAncestor ? exec('git', ['diff', '--name-only', '--no-renames', '-z', fullBase, fullSha]).split('\0').filter(Boolean) : null;
  return { git, fullSha, fullBase, baseIsAncestor, files };
}

/** --plan: which decisions the diff needs and what gets built; no CI lookup. */
export function planRelease({ sha, base, ownerApprovedDeps = false, sensitiveReviewed = false }, exec = run) {
  const { files } = releaseDiff({ sha, base }, exec);
  const errors = files ? classifyPaths(files, { ownerApprovedDeps, sensitiveReviewed }).map((r) => `${r.file}: ${r.reason}`) : ['the revision in production is not an ancestor of this commit'];
  return { ok: !errors.length, errors, files: files ?? [], nothing: files !== null && isToolingOnly(files), web: isWebOnly(files) };
}

/** exec(cmd, args) -> stdout; injectable so the refusal rules can be tested without git, gh or a network. */
export function generate({ sha, base, prHead = '', ownerApprovedDeps = false, sensitiveReviewed = false }, exec = run) {
  const { git, fullSha, fullBase, baseIsAncestor, files } = releaseDiff({ sha, base }, exec);
  const tree = git('rev-parse', '--verify', `${fullSha}^{tree}`);
  const runCommit = prHead ? git('rev-parse', '--verify', `${prHead}^{commit}`) : fullSha;
  const runHeadTree = git('rev-parse', '--verify', `${runCommit}^{tree}`);
  const query = prHead ? 'event=pull_request' : 'event=push&branch=main';
  const repo = exec('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']).trim();
  const runs = JSON.parse(exec('gh', ['api', `repos/${repo}/actions/runs?head_sha=${runCommit}&${query}&per_page=30`])).workflow_runs || [];
  const ci = runs.filter((r) => r.name === WORKFLOW && r.head_sha === runCommit).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  let jobs = [];
  if (ci) jobs = JSON.parse(exec('gh', ['api', `repos/${repo}/actions/runs/${ci.id}/jobs?per_page=100`])).jobs || [];
  const runFacts = ci && { id: ci.id, url: ci.html_url, workflow: ci.name, event: ci.event, branch: ci.head_branch, head_sha: ci.head_sha, status: ci.status, conclusion: ci.conclusion };
  const result = buildGithubCiReport({ sha: fullSha, tree, base: fullBase, baseIsAncestor, run: runFacts, runHeadTree, jobs, files, ownerApprovedDeps, sensitiveReviewed });
  return { ...result, tree, sha: fullSha };
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(2); }
  if (args.plan) {
    let plan;
    try { plan = planRelease(args); } catch (e) { process.stderr.write(`ci-report-from-github: ${e.message}\n`); process.exit(1); }
    if (!plan.ok) { process.stderr.write(`NEEDS A DECISION:\n${plan.errors.map((e) => `  - ${e}`).join('\n')}\n`); process.exit(1); }
    process.stdout.write(plan.nothing ? 'nothing that runs in production changed\n' : `${plan.files.length} changed file(s), builds ${plan.web ? 'the web app only' : 'all images'}\n`);
    process.exit(plan.nothing ? 3 : 0);
  }
  let res;
  try { res = generate(args); } catch (e) { process.stderr.write(`ci-report-from-github: ${e.message}\n`); process.exit(1); }
  if (!res.ok) {
    process.stderr.write(`REFUSED: no CI report written, nothing released.\n${res.errors.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
  }
  const out = path.resolve(args.out || `.claude/ci-github-${res.tree}.json`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(res.report, null, 2)}\n`);
  process.stdout.write(`OK: ${out}\n  run ${res.report.run.url}\n  ${res.report.diff.files.length} changed file(s) since ${res.report.base.slice(0, 8)}\n  upload as: /opt/serwerek/releases/ci-reports/${res.tree}.json\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
