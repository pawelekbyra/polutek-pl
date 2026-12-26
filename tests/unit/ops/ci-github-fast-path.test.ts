import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildGithubCiReport, checkJobs, classifyPaths, githubCiFacts, isToolingOnly, isWebOnly, REQUIRED_JOBS } from '@/deploy/release/lib/ci-github.mjs';
import { generate, parseArgs, planRelease } from '@/scripts/ops/ci-report-from-github.mjs';

// The CI gate of a release is a green GitHub Actions run of exactly the released content; money, access, data, video and infra
// need a deliberate yes. Nothing here uses the network, gh or the production server.

const SHA = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const run = { id: 77, url: 'https://github.com/o/r/actions/runs/77', workflow: 'CI', event: 'push', branch: 'main', head_sha: SHA, status: 'completed', conclusion: 'success' };
const jobs = [
  { name: 'static (prisma, typecheck, lint, architecture, i18n)', conclusion: 'success' },
  { name: 'unit (vitest)', conclusion: 'success' },
  { name: 'postgres (migrations + tests/postgres on PG 17)', conclusion: 'success' },
  { name: 'actionlint (workflow syntax)', conclusion: 'success' },
  { name: 'heavy (ffmpeg, Chromium, stack tests)', conclusion: 'skipped' },
  { name: 'npm audit (production deps, informational)', conclusion: 'failure' },
];
const input = (over = {}) => ({ sha: SHA, tree: TREE, base: BASE, baseIsAncestor: true, run, jobs, files: ['app/components/footer/SocialIcons.tsx', 'app/globals.css'], ...over });
const refusedFiles = (files: string[], opts = {}) => classifyPaths(files, opts).map((r: { file: string }) => r.file);

describe('what stops a release', () => {
  it('lets through UI, text, tests, docs and tooling, whatever word is in the name', () => {
    expect(refusedFiles([
      'app/components/footer/SocialIcons.tsx', 'app/globals.css', 'public/icons/a.svg', 'docs/operations/ADMIN-ACCESS-NOTES.md', 'README.md',
      'tests/unit/payments/stripe-webhook.test.ts', 'lib/i18n/catalog/premium-pass/de.json', 'app/components/PremiumWallTile.tsx',
      'app/components/premium-pass/premium-pass.module.css', 'app/components/auth/UserMenu.tsx', 'app/[locale]/premium/page.tsx', 'lib/ui-flags.ts',
      'playwright.config.ts', 'playwright.device.config.ts', 'eslint.config.mjs', 'package.json', '.github/workflows/ci.yml',
      'scripts/ops/ship.sh', 'scripts/check-hotspots.ts', 'deploy/release/release-build.sh',
    ])).toEqual([]);
  });

  it.each([
    'prisma/schema.prisma', 'prisma/migrations/20261208120000_x/migration.sql', 'app/api/checkout/create-intent/route.ts',
    'app/api/webhooks/stripe/route.ts', 'app/components/premium-pass/PremiumCheckout.tsx', 'lib/auth/hooks.ts',
    'lib/modules/access/application/check-video-access.use-case.ts', 'lib/modules/patron-zone/domain/seller.ts',
    'scripts/hls/first-frame.mjs', 'scripts/video-worker.ts', 'workers/hls-edge/worker.mjs', 'deploy/serwerek/Dockerfile',
    'lib/modules/playback/application/self-hls-plan.ts', 'middleware.ts', 'next.config.mjs', 'apps/admin/lib/auth/session.ts',
  ])('stops %s until it is reviewed on purpose', (file) => {
    expect(refusedFiles([file])).toEqual([file]);
    expect(refusedFiles([file], { sensitiveReviewed: true })).toEqual([]);
  });

  it('refuses the lockfile unless the owner approved a dependency change', () => {
    expect(refusedFiles(['package.json', 'package-lock.json'], { sensitiveReviewed: true })).toEqual(['package-lock.json']);
    expect(refusedFiles(['package.json', 'package-lock.json'], { ownerApprovedDeps: true })).toEqual([]);
    expect(refusedFiles(['package-lock.json', 'prisma/schema.prisma'], { ownerApprovedDeps: true })).toEqual(['prisma/schema.prisma']);
  });

  it('builds only the web app for app/ and public/, everything for shared code, nothing for tooling', () => {
    expect(isWebOnly(['app/components/preload/gate-void.ts', 'playwright.config.ts', 'tests/unit/a.test.ts', 'scripts/ops/x.mjs'])).toBe(true);
    for (const f of ['lib/ui-flags.ts', 'package.json', 'prisma/schema.prisma', 'apps/admin/app/page.tsx', 'scripts/video-worker.ts', 'tsconfig.json']) expect(isWebOnly(['app/a.tsx', f])).toBe(false);
    expect(isToolingOnly(['playwright.config.ts', 'docs/a.md'])).toBe(true);
    expect(isToolingOnly(['app/a.tsx', 'docs/a.md'])).toBe(false);
  });

  it('refuses paths that leave the repository', () => {
    expect(refusedFiles(['../etc/passwd', '/abs/file.css'])).toEqual(['../etc/passwd', '/abs/file.css']);
  });
});

describe('required jobs', () => {
  it('needs static, unit, postgres and actionlint, each exactly once and green (heavy and audit are not required)', () => {
    expect(REQUIRED_JOBS).toEqual(['static', 'unit', 'postgres', 'actionlint']);
    expect(checkJobs(jobs)).toEqual([]);
  });

  it('refuses a missing, failed, cancelled, skipped or duplicated required job', () => {
    expect(checkJobs(jobs.filter((j) => !j.name.startsWith('postgres')))).toEqual(['required job postgres: missing']);
    expect(checkJobs(jobs.map((j) => (j.name.startsWith('unit') ? { ...j, conclusion: 'failure' } : j)))[0]).toContain('unit concluded failure');
    expect(checkJobs(jobs.map((j) => (j.name.startsWith('static') ? { ...j, conclusion: 'cancelled' } : j)))[0]).toContain('static concluded cancelled');
    expect(checkJobs(jobs.map((j) => (j.name.startsWith('actionlint') ? { ...j, conclusion: 'skipped' } : j)))[0]).toContain('actionlint concluded skipped');
    expect(checkJobs([...jobs, jobs[1]])).toEqual(['required job unit: found more than once']);
  });
});

describe('report generation refuses unless every rule holds', () => {
  it('writes a labelled github-actions report for a green run on a frontend-only diff', () => {
    const res = buildGithubCiReport(input());
    expect(res.errors).toEqual([]);
    expect(res.report).toMatchObject({ source: 'github-actions', schema: 'polutek-ci-github/1', ok: true, dirty: false, head: SHA, tree: TREE, base: BASE, owner_approved_deps: false });
    expect(res.report!.run).toMatchObject({ id: 77, url: run.url, event: 'push', branch: 'main', conclusion: 'success' });
    expect(res.report!.diff.files).toEqual(['app/components/footer/SocialIcons.tsx', 'app/globals.css']);
    expect(res.report!.results.map((r: { id: string }) => r.id)).toEqual(['static', 'unit', 'postgres', 'actionlint']);
    expect(res.report!).not.toHaveProperty('options');
  });

  it('refuses a run for another commit, a PR run, a run on another branch, a red or unfinished run, or a missing run', () => {
    expect(buildGithubCiReport(input({ run: { ...run, head_sha: 'd'.repeat(40) } })).errors[0]).toContain('the run is for');
    expect(buildGithubCiReport(input({ run: { ...run, event: 'pull_request' } })).errors.join()).toContain('tested other content');
    expect(buildGithubCiReport(input({ run: { ...run, branch: 'feat/x' } })).errors.join()).toContain('only the push run of main');
    expect(buildGithubCiReport(input({ run: { ...run, conclusion: 'failure' } })).errors.join()).toContain('not success');
    expect(buildGithubCiReport(input({ run: { ...run, status: 'in_progress', conclusion: null } })).errors.join()).toContain('not completed');
    expect(buildGithubCiReport(input({ run: undefined })).ok).toBe(false);
  });

  it('accepts the run of the pull request only when its head has exactly the released tree', () => {
    const prRun = { ...run, event: 'pull_request', branch: 'feat/x', head_sha: 'd'.repeat(40) };
    expect(buildGithubCiReport(input({ run: prRun, runHeadTree: TREE })).errors).toEqual([]);
    expect(buildGithubCiReport(input({ run: prRun, runHeadTree: 'e'.repeat(40) })).errors.join()).toContain('tested other content');
    expect(buildGithubCiReport(input({ run: { ...prRun, conclusion: 'failure' }, runHeadTree: TREE })).ok).toBe(false);
  });

  it('refuses a failed required job, and does not care about heavy or audit', () => {
    expect(buildGithubCiReport(input({ jobs: jobs.map((j) => (j.name.startsWith('unit') ? { ...j, conclusion: 'failure' } : j)) })).ok).toBe(false);
    expect(buildGithubCiReport(input()).ok).toBe(true);
  });

  it('refuses when the diff touches a migration, a payment path or the encoder, naming the file', () => {
    const res = buildGithubCiReport(input({ files: ['app/globals.css', 'prisma/migrations/20261209000000_x/migration.sql', 'scripts/hls/first-frame.mjs'] }));
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toContain('prisma/migrations/20261209000000_x/migration.sql');
    expect(res.errors.join('\n')).toContain('scripts/hls/first-frame.mjs');
    expect(res.errors.join('\n')).not.toContain('app/globals.css');
  });

  it('refuses a base that is not an ancestor, a missing base or a missing file list', () => {
    expect(buildGithubCiReport(input({ baseIsAncestor: false })).errors).toContain('base is not an ancestor of the released commit');
    expect(buildGithubCiReport(input({ base: 'main' })).ok).toBe(false);
    expect(buildGithubCiReport(input({ files: null })).ok).toBe(false);
  });

  it('records an owner-approved dependency change and refuses it without the approval', () => {
    expect(buildGithubCiReport(input({ files: ['package-lock.json'] })).ok).toBe(false);
    const ok = buildGithubCiReport(input({ files: ['package.json', 'package-lock.json'], ownerApprovedDeps: true }));
    expect(ok.report!.owner_approved_deps).toBe(true);
  });
});

describe('the CLI logic (git and gh replaced by fakes)', () => {
  const fake = (over: { jobs?: unknown[]; runs?: unknown[]; files?: string[]; ancestor?: boolean } = {}) => (cmd: string, args: string[]) => {
    const line = [cmd, ...args].join(' ');
    if (line.includes('rev-parse --verify') && line.includes('^{tree}')) return `${TREE}\n`;
    if (line.includes('rev-parse --verify') && line.includes(BASE.slice(0, 7))) return `${BASE}\n`;
    if (line.includes('rev-parse --verify')) return `${SHA}\n`;
    if (line.includes('merge-base --is-ancestor')) { if (over.ancestor === false) throw new Error('not ancestor'); return ''; }
    if (line.includes('git diff')) return `${(over.files ?? ['app/globals.css']).join('\0')}\0`;
    if (line.startsWith('gh repo view')) return 'o/r\n';
    if (line.includes('/jobs')) return JSON.stringify({ jobs: over.jobs ?? jobs });
    if (line.includes('/actions/runs?')) return JSON.stringify({ workflow_runs: over.runs ?? [{ id: 77, name: 'CI', html_url: run.url, event: 'push', head_branch: 'main', head_sha: SHA, status: 'completed', conclusion: 'success', created_at: '2026-12-09T10:00:00Z' }] });
    throw new Error(`unexpected ${line}`);
  };

  it('produces a report for a green run', () => {
    const res = generate({ sha: 'HEAD', base: BASE.slice(0, 7) }, fake());
    expect(res.ok).toBe(true);
    expect(res.report!.run.url).toBe(run.url);
    expect(res.tree).toBe(TREE);
  });

  it('refuses when no push run exists for the commit', () => {
    const res = generate({ sha: 'HEAD', base: BASE.slice(0, 7) }, fake({ runs: [] }));
    expect(res.ok).toBe(false);
    expect(res.errors.join()).toContain('no GitHub Actions run');
  });

  it('refuses a red job, a migration in the diff and a non-ancestor base', () => {
    expect(generate({ sha: 'HEAD', base: BASE.slice(0, 7) }, fake({ jobs: jobs.map((j) => (j.name.startsWith('postgres') ? { ...j, conclusion: 'failure' } : j)) })).ok).toBe(false);
    expect(generate({ sha: 'HEAD', base: BASE.slice(0, 7) }, fake({ files: ['prisma/migrations/1/migration.sql'] })).ok).toBe(false);
    expect(generate({ sha: 'HEAD', base: BASE.slice(0, 7) }, fake({ ancestor: false })).ok).toBe(false);
  });

  it('plans before the merge: asks only about sensitive files and knows when nothing needs a release', () => {
    const plan = (files: string[], over = {}) => planRelease({ sha: 'HEAD', base: BASE.slice(0, 7), ...over }, fake({ files }));
    expect(plan(['app/components/preload/gate-void.ts', 'playwright.config.ts', 'package.json'])).toMatchObject({ ok: true, web: false, nothing: false });
    expect(plan(['app/components/preload/gate-void.ts', 'playwright.config.ts'])).toMatchObject({ ok: true, web: true });
    expect(plan(['playwright.config.ts'])).toMatchObject({ ok: true, nothing: true });
    expect(plan(['prisma/schema.prisma']).ok).toBe(false);
    expect(plan(['prisma/schema.prisma'], { sensitiveReviewed: true }).ok).toBe(true);
  });

  it('requires --sha and --base and rejects unknown arguments', () => {
    expect(() => parseArgs(['--base', 'x'])).toThrow('--sha');
    expect(() => parseArgs(['--sha', 'x'])).toThrow('--base');
    expect(() => parseArgs(['--sha', 'x', '--base', 'y', '--force'])).toThrow('unknown argument');
    expect(parseArgs(['--sha', 'x', '--base', 'y', '--owner-approved-deps'])).toMatchObject({ sha: 'x', base: 'y', ownerApprovedDeps: true });
  });
});

describe('server side gate (manifest.mjs ci-gate) on a real git repository', () => {
  const root = path.resolve(__dirname, '../../..');
  const manifestCli = path.join(root, 'deploy/release/lib/manifest.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'ci-github-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...a: string[]) => {
    const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  mkdirSync(path.join(dir, 'app/components'), { recursive: true });
  mkdirSync(path.join(dir, 'prisma'), { recursive: true });
  writeFileSync(path.join(dir, 'app/components/A.tsx'), 'a\n');
  git('add', '-A'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(path.join(dir, 'app/components/A.tsx'), 'b\n');
  git('add', '-A'); git('commit', '-qm', 'ui');
  const uiSha = git('rev-parse', 'HEAD'); const uiTree = git('rev-parse', 'HEAD^{tree}');
  writeFileSync(path.join(dir, 'prisma/schema.prisma'), 'model X {}\n');
  git('add', '-A'); git('commit', '-qm', 'schema');
  const dbSha = git('rev-parse', 'HEAD'); const dbTree = git('rev-parse', 'HEAD^{tree}');

  const gate = (report: unknown, sha: string, tree: string) => {
    const f = path.join(dir, `r-${sha.slice(0, 6)}-${Math.random().toString(16).slice(2)}.json`);
    const out = mkdtempSync(path.join(dir, 'out-'));
    writeFileSync(f, JSON.stringify(report));
    const r = spawnSync(process.execPath, [manifestCli, 'ci-gate', '--report', f, '--tree', tree, '--sha', sha, '--repo', dir, '--out-dir', out, '--allow-no-ci', '0', '--reason', '', '--by', 't'], { encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, facts: r.status === 0 ? JSON.parse(readFileSync(path.join(out, 'local-ci.json'), 'utf8')) : null };
  };
  const reportFor = (sha: string, tree: string, files: string[], over = {}) => ({
    ...buildGithubCiReport({ sha, tree, base, baseIsAncestor: true, run: { ...run, head_sha: sha }, jobs, files }).report, ...over,
  });

  it('accepts a report whose claims match the repository and records the GitHub run as the CI source', () => {
    const res = gate(reportFor(uiSha, uiTree, ['app/components/A.tsx']), uiSha, uiTree);
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    expect(res.facts).toMatchObject({ ok: true, source: 'github-actions', base, run: { id: 77, url: run.url }, changed_files: 1 });
    expect(JSON.parse(res.stdout).local_ci).toMatchObject({ source: 'github-actions', run: run.url });
  });

  it('refuses a report that hides a schema change: the server computes the diff itself', () => {
    const lying = reportFor(dbSha, dbTree, ['app/components/A.tsx']);
    const res = gate(lying, dbSha, dbTree);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('differ from git diff');
    expect(res.stderr).toContain('prisma/schema.prisma');
  });

  it('refuses a report for another commit or tree, an unknown source and a red run', () => {
    expect(gate(reportFor(uiSha, uiTree, ['app/components/A.tsx']), dbSha, dbTree).status).not.toBe(0);
    expect(gate(reportFor(uiSha, uiTree, ['app/components/A.tsx'], { source: 'somebody-else' }), uiSha, uiTree).stderr).toContain("unknown CI report source 'somebody-else'");
    const red = reportFor(uiSha, uiTree, ['app/components/A.tsx']);
    red.run = { ...red.run!, conclusion: 'failure' } as typeof red.run;
    expect(gate(red, uiSha, uiTree).status).not.toBe(0);
  });

  it('accepts a pull request run only when the server finds the same tree on its head commit', () => {
    const pr = (head_sha: string) => {
      const report = reportFor(uiSha, uiTree, ['app/components/A.tsx']);
      return { ...report, run: { ...report.run, event: 'pull_request', branch: 'feat/x', head_sha } };
    };
    git('checkout', '-q', '-b', 'pr', base);
    writeFileSync(path.join(dir, 'app/components/A.tsx'), 'b\n');
    git('add', 'app'); git('commit', '-qm', 'same content, other commit');
    const prHead = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    expect(prHead).not.toBe(uiSha);
    expect(gate(pr(prHead), uiSha, uiTree).stderr).toBe('');
    expect(gate(pr(dbSha), uiSha, uiTree).stderr).toContain('tested other content');
    expect(gate(pr('f'.repeat(40)), uiSha, uiTree).stderr).toContain('tested other content');
  });

  it('refuses a base that is not in the repository', () => {
    const res = gate(reportFor(uiSha, uiTree, ['app/components/A.tsx'], { diff: { base: 'e'.repeat(40), files: ['app/components/A.tsx'] }, base: 'e'.repeat(40) }), uiSha, uiTree);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('not an ancestor');
  });

  it('githubCiFacts alone never trusts the report file list', () => {
    const rep = reportFor(uiSha, uiTree, ['app/components/A.tsx']);
    expect(githubCiFacts(rep, { sha: uiSha, tree: uiTree, reportSha256: 'x', diffFiles: ['app/components/A.tsx'], baseIsAncestor: true }).errors).toEqual([]);
    expect(githubCiFacts(rep, { sha: uiSha, tree: uiTree, reportSha256: 'x', diffFiles: null, baseIsAncestor: true }).errors).toContain('server did not compute the changed files');
  });
});
