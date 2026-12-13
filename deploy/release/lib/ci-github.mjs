// Fast release path: the CI gate of release-build.sh may be satisfied by the green GitHub Actions run of the merged commit
// instead of a local CI run, but ONLY for releases that cannot touch money, access, data or the encoder.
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

// Paths a fast-path release may change (everything else is refused, i.e. needs the full path with local CI).
const ALLOW = [
  /^app\/components\/.+\.(tsx?|css)$/,
  /^app\/globals\.css$/,
  /^public\//,
  /^docs\//,
  /^tests\//,
  /^lib\/i18n\/catalog\/.+\.json$/,
  /\.md$/,
];
// Refused whatever the allowlist says: money, access, data, encoder, infra, build configuration. Deliberately loose
// (a substring anywhere in the path): a harmless file with such a word in its name goes the full way, never the other way round.
const DENY = /(prisma|migration|payment|stripe|checkout|auth|access|premium|webhook|encoder|hls|video-pipeline|secret|\.env|^deploy\/|^\.github\/|^scripts\/|^workers\/|^services\/|^apps\/|^lib\/(?!i18n\/catalog\/)|^middleware|^next\.config|dockerfile|docker-compose)/i;
// Files that only change looks (owner decision 2026-12-13): allowed even though a word in their name is on the deny list.
// Access is enforced on the server; these files only draw. Tests are not part of any image.
const VISUAL = [
  /^app\/components\/.+\.css$/,
  /^app\/globals\.css$/,
  /^app\/components\/PremiumWallTile\.tsx$/,
  /^app\/components\/premium-pass\/PremiumBadge\.tsx$/,
  /^app\/components\/AccessLockOverlay\.tsx$/,
  /^tests\//,
];
// A release whose whole diff is here changes only the web app: release-build.sh then builds the app image alone.
const WEB_ONLY = /^(app\/components\/|app\/globals\.css$|public\/|tests\/|docs\/)|\.md$/;
export const isWebOnly = (files) => Array.isArray(files) && files.length > 0 && files.every((f) => WEB_ONLY.test(f));
const DEPS = new Set(['package.json', 'package-lock.json']);

/**
 * Splits changed paths into allowed and refused (with the reason). package.json / package-lock.json are refused unless the
 * owner explicitly approved a dependency change (ownerApprovedDeps), which is recorded in the report.
 */
export function classifyPaths(files, { ownerApprovedDeps = false } = {}) {
  const refused = [];
  for (const raw of files) {
    const f = String(raw).replace(/\\/g, '/').replace(/^\.\//, '');
    if (DEPS.has(f)) { if (!ownerApprovedDeps) refused.push({ file: f, reason: 'dependency change needs the owner approval (--owner-approved-deps)' }); continue; }
    if (f.startsWith('/') || f.split('/').includes('..')) refused.push({ file: f, reason: 'path outside the repository' });
    else if (/^docs\//.test(f) || /\.md$/.test(f)) continue; // documentation cannot change behaviour, whatever its name says
    else if (VISUAL.some((re) => re.test(f))) continue;
    else if (DENY.test(f)) refused.push({ file: f, reason: 'touches payments, access, auth, data, encoder, infra or build configuration' });
    else if (!ALLOW.some((re) => re.test(f))) refused.push({ file: f, reason: 'not on the fast-path allowlist (app/components, app/globals.css, public, docs, tests, i18n catalog)' });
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

function checkRun(run, sha) {
  const errors = [];
  if (!run || typeof run !== 'object') return ['no GitHub Actions run'];
  if (run.head_sha !== sha) errors.push(`the run is for ${String(run.head_sha).slice(0, 12)}, the release is ${String(sha).slice(0, 12)}`);
  if (run.workflow !== WORKFLOW) errors.push(`run workflow is ${run.workflow}, not ${WORKFLOW}`);
  if (run.event !== 'push' || run.branch !== 'main') errors.push(`run is ${run.event} on ${run.branch}: only the push run of main (the merged commit) counts`);
  if (run.status !== undefined && run.status !== 'completed') errors.push(`run is ${run.status}, not completed`);
  if (run.conclusion !== 'success') errors.push(`run concluded ${run.conclusion || 'nothing'}, not success`);
  return errors;
}

/**
 * Builds the report from facts fetched with gh/git. { ok, errors, report }: report only when errors is empty.
 * sha/tree: the released commit; base: the revision running in production now; files: `git diff --name-only --no-renames base sha`.
 */
export function buildGithubCiReport({ sha, tree, base, baseIsAncestor, run, jobs, files, ownerApprovedDeps = false, now = new Date().toISOString() }) {
  const errors = [...checkRun(run, sha), ...checkJobs(jobs)];
  if (!/^[0-9a-f]{40}$/.test(sha || '')) errors.push('sha must be the full 40-character commit id');
  if (!/^[0-9a-f]{40}$/.test(tree || '')) errors.push('tree must be a 40-character git tree id');
  if (!/^[0-9a-f]{40}$/.test(base || '')) errors.push('base must be the full commit id of the revision running in production');
  if (baseIsAncestor !== true) errors.push('base is not an ancestor of the released commit');
  if (!Array.isArray(files)) errors.push('changed files list missing');
  else for (const r of classifyPaths(files, { ownerApprovedDeps })) errors.push(`${r.file}: ${r.reason}`);
  if (errors.length) return { ok: false, errors, report: null };
  const report = {
    schema: SCHEMA, source: SOURCE, ok: true, dirty: false, created: now,
    head: sha, tree, base, owner_approved_deps: ownerApprovedDeps === true,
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
 * caller (`diffFiles`, `baseIsAncestor`). Returns { facts, errors } in the shape localCiFacts uses (results, skipped, ...).
 */
export function githubCiFacts(report, { sha, tree, reportSha256, diffFiles, baseIsAncestor }) {
  const errors = [];
  if (!report || typeof report !== 'object') return { facts: null, errors: ['GitHub CI report is not JSON'] };
  if (report.source !== SOURCE || report.schema !== SCHEMA) errors.push('not a github-actions CI report');
  if (report.ok !== true) errors.push('report is not ok');
  if (report.dirty) errors.push('report claims a dirty tree');
  if (report.head !== sha) errors.push(`report is for commit ${String(report.head).slice(0, 12)}, the release is ${String(sha).slice(0, 12)}`);
  if (report.tree !== tree) errors.push(`report is for tree ${String(report.tree).slice(0, 12)}, the release is tree ${String(tree).slice(0, 12)}`);
  errors.push(...checkRun(report.run, sha), ...checkJobs(report.jobs));
  const base = report.diff?.base;
  if (!/^[0-9a-f]{40}$/.test(base || '') || report.base !== base) errors.push('report has no valid base revision');
  if (baseIsAncestor !== true) errors.push('base revision is not an ancestor of the released commit');
  if (!Array.isArray(diffFiles)) errors.push('server did not compute the changed files');
  else {
    const mine = [...diffFiles].sort().join('\n');
    if (mine !== [...(report.diff?.files || [])].sort().join('\n')) errors.push('changed files in the report differ from git diff base..release on the server');
    for (const r of classifyPaths(diffFiles, { ownerApprovedDeps: report.owner_approved_deps === true })) errors.push(`${r.file}: ${r.reason}`);
  }
  if (errors.length) return { facts: null, errors };
  return {
    errors,
    facts: {
      ok: true, source: SOURCE, head: report.head, tree: report.tree, base, started_at: report.created ?? null,
      report_sha256: reportSha256, strict: false, options: report.owner_approved_deps ? ['owner-approved-deps'] : [],
      run: { id: report.run.id, url: report.run.url },
      jobs: report.jobs.map((j) => ({ name: j.name, conclusion: j.conclusion })),
      changed_files: diffFiles.length, web_only: isWebOnly(diffFiles),
      results: report.results, skipped: [],
    },
  };
}
