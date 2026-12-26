// The CI gate of a release is the green GitHub Actions run of exactly the released content (owner decision 2026-12-26: tests run
// once, on GitHub, not again on the owner's computer). A local CI report is still accepted by the server, but not needed.
//
// One module, two users (no dependencies, plain node):
//   - scripts/ops/ci-report-from-github.mjs  builds the report (refuses unless every rule below holds), and
//   - deploy/release/lib/manifest.mjs `ci-gate` re-checks the same rules on the server before anything is built.
// The report is NOT a local CI report and is never labelled as one: `source: "github-actions"`, run id and URL, the jobs with
// their conclusions, the base revision and the full list of changed files. Docs: docs/operations/RELEASE-PROCESS.md.

export const SOURCE = 'github-actions';
export const SCHEMA = 'polutek-ci-github/1';
export const WORKFLOW = 'CI';
// Jobs of .github/workflows/ci.yml that must have concluded `success` (matched by the first word of the job name).
// heavy is on demand, audit is informational: neither is required.
export const REQUIRED_JOBS = Object.freeze(['static', 'unit', 'postgres', 'actionlint']);

// Never part of a running image's behaviour: tests, docs, developer and release tooling. Blocks nothing, rebuilds nothing.
const TOOLING = /^(tests\/|docs\/|\.github\/|\.claude\/|deploy\/release\/|scripts\/(ops|dev|loadtest)\/|scripts\/check-[^/]+$|(playwright|vitest|eslint)[^/]*\.config\.[a-z]+$|\.gitignore$|\.gitattributes$)|\.md$/;
// Only draws or only says something, whatever its name: css, public assets, translations.
const LOOKS = /^(app\/.+\.css$|public\/|lib\/i18n\/catalog\/)/;
// Pages and components: the server decides about access, so only the money UI is sensitive here.
const UI = /^app\/(?!api\/)/;
const UI_SENSITIVE = /(payment|stripe|checkout)/i;
// Everything else: money, access, data, video, infra. Loose on purpose (a substring anywhere in the path).
const SENSITIVE = /(prisma|migration|payment|stripe|checkout|auth|access|premium|patron-zone|sales|playback|webhook|encoder|hls|video-pipeline|video-worker|secret|\.env|^deploy\/|^workers\/|^services\/|^scripts\/serwerek\/|^middleware|^next\.config|dockerfile|docker-compose)/i;
// A release whose whole diff is here changes only the web app: release-build.sh then builds the app image alone.
// (app/ is copied into the worker image too, but the worker uses only erased types from it.)
export const isWebOnly = (files) => Array.isArray(files) && files.length > 0 && files.every((f) => TOOLING.test(f) || /^(app|public)\//.test(f));
/** Nothing that runs in production changed: no release needed. */
export const isToolingOnly = (files) => Array.isArray(files) && files.every((f) => TOOLING.test(f));

export function isSensitive(f) {
  if (TOOLING.test(f) || LOOKS.test(f)) return false;
  return UI.test(f) ? UI_SENSITIVE.test(f) : SENSITIVE.test(f);
}

/**
 * Paths that stop the release until somebody says yes on purpose (with the reason). The answer is recorded in the report:
 *  - sensitiveReviewed: payments, sign-in, access, database, video, infra were changed deliberately and checked;
 *  - ownerApprovedDeps: the owner approved a dependency change. A dependency cannot change without the lockfile (npm ci refuses),
 *    so package.json alone (e.g. a new npm script) needs no approval.
 */
export function classifyPaths(files, { ownerApprovedDeps = false, sensitiveReviewed = false } = {}) {
  const refused = [];
  for (const raw of files) {
    const f = String(raw).replace(/\\/g, '/').replace(/^\.\//, '');
    if (f.startsWith('/') || f.split('/').includes('..')) refused.push({ file: f, reason: 'path outside the repository' });
    else if (f === 'package-lock.json') { if (!ownerApprovedDeps) refused.push({ file: f, reason: 'dependency change needs the owner approval (--owner-approved-deps)' }); }
    else if (!sensitiveReviewed && isSensitive(f)) refused.push({ file: f, reason: 'touches payments, sign-in, access, data, video or infra: check it on purpose, then --sensitive-reviewed' });
  }
  return refused;
}

const jobKey = (name) => String(name || '').trim().split(/\s+/)[0].toLowerCase();

/** The required jobs of a run: each exactly once and `success`. Returns error texts. */
export function checkJobs(jobs) {
  const errors = [];
  for (const need of REQUIRED_JOBS) {
    const hits = (jobs || []).filter((j) => jobKey(j.name) === need);
    if (hits.length !== 1) errors.push(`required job ${need}: ${hits.length ? 'found more than once' : 'missing'}`);
    else if (hits[0].conclusion !== 'success') errors.push(`required job ${need} concluded ${hits[0].conclusion || hits[0].status || 'unknown'}, not success`);
  }
  return errors;
}

/**
 * The run must have tested exactly the released content: the push run of main for the release commit, or the run of the PR
 * whose head has the same git tree (`runHeadTree`, computed from git, never taken from the report).
 */
function checkRun(run, { sha, tree, runHeadTree }) {
  const errors = [];
  if (!run || typeof run !== 'object') return ['no GitHub Actions run'];
  if (run.workflow !== WORKFLOW) errors.push(`run workflow is ${run.workflow}, not ${WORKFLOW}`);
  if (run.event === 'pull_request') {
    if (!runHeadTree || runHeadTree !== tree) errors.push(`the pull request run tested other content (tree ${String(runHeadTree).slice(0, 12)}) than the release (tree ${String(tree).slice(0, 12)})`);
  } else {
    if (run.head_sha !== sha) errors.push(`the run is for ${String(run.head_sha).slice(0, 12)}, the release is ${String(sha).slice(0, 12)}`);
    if (run.event !== 'push' || run.branch !== 'main') errors.push(`run is ${run.event} on ${run.branch}: only the push run of main or the run of the merged pull request counts`);
  }
  if (run.status !== undefined && run.status !== 'completed') errors.push(`run is ${run.status}, not completed`);
  if (run.conclusion !== 'success') errors.push(`run concluded ${run.conclusion || 'nothing'}, not success`);
  return errors;
}

/**
 * Builds the report from facts fetched with gh/git. { ok, errors, report }: report only when errors is empty.
 * sha/tree: the released commit; base: the revision running in production now; files: `git diff --name-only --no-renames base sha`.
 */
export function buildGithubCiReport({ sha, tree, base, baseIsAncestor, run, runHeadTree = '', jobs, files, ownerApprovedDeps = false, sensitiveReviewed = false, now = new Date().toISOString() }) {
  const errors = [...checkRun(run, { sha, tree, runHeadTree }), ...checkJobs(jobs)];
  if (!/^[0-9a-f]{40}$/.test(sha || '')) errors.push('sha must be the full 40-character commit id');
  if (!/^[0-9a-f]{40}$/.test(tree || '')) errors.push('tree must be a 40-character git tree id');
  if (!/^[0-9a-f]{40}$/.test(base || '')) errors.push('base must be the full commit id of the revision running in production');
  if (baseIsAncestor !== true) errors.push('base is not an ancestor of the released commit');
  if (!Array.isArray(files)) errors.push('changed files list missing');
  else for (const r of classifyPaths(files, { ownerApprovedDeps, sensitiveReviewed })) errors.push(`${r.file}: ${r.reason}`);
  if (errors.length) return { ok: false, errors, report: null };
  const report = {
    schema: SCHEMA, source: SOURCE, ok: true, dirty: false, created: now,
    head: sha, tree, base, owner_approved_deps: ownerApprovedDeps === true, sensitive_reviewed: sensitiveReviewed === true,
    run: { id: run.id, url: run.url, workflow: run.workflow, event: run.event, branch: run.branch, head_sha: run.head_sha, status: run.status ?? 'completed', conclusion: run.conclusion },
    jobs: jobs.map((j) => ({ name: j.name, conclusion: j.conclusion })),
    required_jobs: [...REQUIRED_JOBS],
    diff: { base, files: [...files].sort() },
    results: REQUIRED_JOBS.map((id) => ({ id, status: 'PASS' })),
  };
  return { ok: true, errors: [], report };
}

/**
 * Server side re-check of a report (manifest.mjs ci-gate): same rules, plus the base/diff recomputed from the repo by the
 * caller (`diffFiles`, `baseIsAncestor`, `runHeadTree`). Returns { facts, errors } in the shape localCiFacts uses (results, skipped, ...).
 */
export function githubCiFacts(report, { sha, tree, reportSha256, diffFiles, baseIsAncestor, runHeadTree = '' }) {
  const errors = [];
  if (!report || typeof report !== 'object') return { facts: null, errors: ['GitHub CI report is not JSON'] };
  if (report.source !== SOURCE || report.schema !== SCHEMA) errors.push('not a github-actions CI report');
  if (report.ok !== true) errors.push('report is not ok');
  if (report.dirty) errors.push('report claims a dirty tree');
  if (report.head !== sha) errors.push(`report is for commit ${String(report.head).slice(0, 12)}, the release is ${String(sha).slice(0, 12)}`);
  if (report.tree !== tree) errors.push(`report is for tree ${String(report.tree).slice(0, 12)}, the release is tree ${String(tree).slice(0, 12)}`);
  errors.push(...checkRun(report.run, { sha, tree, runHeadTree }), ...checkJobs(report.jobs));
  const base = report.diff?.base;
  if (!/^[0-9a-f]{40}$/.test(base || '') || report.base !== base) errors.push('report has no valid base revision');
  if (baseIsAncestor !== true) errors.push('base revision is not an ancestor of the released commit');
  if (!Array.isArray(diffFiles)) errors.push('server did not compute the changed files');
  else {
    const mine = [...diffFiles].sort().join('\n');
    if (mine !== [...(report.diff?.files || [])].sort().join('\n')) errors.push('changed files in the report differ from git diff base..release on the server');
    for (const r of classifyPaths(diffFiles, { ownerApprovedDeps: report.owner_approved_deps === true, sensitiveReviewed: report.sensitive_reviewed === true })) errors.push(`${r.file}: ${r.reason}`);
  }
  if (errors.length) return { facts: null, errors };
  return {
    errors,
    facts: {
      ok: true, source: SOURCE, head: report.head, tree: report.tree, base, started_at: report.created ?? null,
      report_sha256: reportSha256, strict: false, options: [...(report.owner_approved_deps ? ['owner-approved-deps'] : []), ...(report.sensitive_reviewed ? ['sensitive-reviewed'] : [])],
      run: { id: report.run.id, url: report.run.url },
      jobs: report.jobs.map((j) => ({ name: j.name, conclusion: j.conclusion })),
      changed_files: diffFiles.length, web_only: isWebOnly(diffFiles),
      results: report.results, skipped: [],
    },
  };
}
