import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_GATE, gateFacts, gateRunsTypecheck, parseVersions } from '@/deploy/release/lib/gate.mjs';

// K06-P3: the build gate on the Hetzner builder runs the type check before any image is built, and a failing gate
// ends the build without images or manifest. Nothing here touches Hetzner, Docker or the production server.

const root = path.resolve(__dirname, '../../..');
const script = readFileSync(path.join(root, 'deploy/release/release-build.sh'), 'utf8');
const gateCli = path.join(root, 'deploy/release/lib/gate.mjs');
const tsc = path.join(root, 'node_modules/typescript/bin/tsc');

describe('default gate', () => {
  it('installs, generates the Prisma client, then type-checks the app and the admin panel, in that order', () => {
    const steps = DEFAULT_GATE.split(' && ');
    expect(steps).toEqual([
      'npm ci --no-audit --no-fund',
      'npx prisma generate',
      'npx tsc -p tsconfig.typecheck.json --noEmit',
    ]);
    expect(readFileSync(path.join(root, 'tsconfig.typecheck.json'), 'utf8')).toContain('apps/admin/**/*.ts');
  });

  it('is what release-build.sh uses unless RB_GATE is set', () => {
    expect(script).toContain('RB_GATE="${RB_GATE:-$(node "$RELEASE_LIB/gate.mjs" default)}"');
    const cli = spawnSync(process.execPath, [gateCli, 'default'], { encoding: 'utf8' });
    expect(cli.stdout).toBe(DEFAULT_GATE);
  });
});

describe('gateRunsTypecheck', () => {
  it.each([
    [DEFAULT_GATE, true],
    ['npm ci && npm run typecheck', true],
    ['npm ci && npx tsc --noEmit', true],
    ['npm ci --no-audit --no-fund', false],
    ['npm ci && echo tscript', false],
    ['echo ok', false],
  ])('%s -> %s', (cmd, expected) => {
    expect(gateRunsTypecheck(cmd)).toBe(expected);
  });
});

describe('gateFacts', () => {
  it('is ok only for exit code 0 and references the log by hash', () => {
    const ok = gateFacts({ cmd: DEFAULT_GATE, seconds: 120, exitCode: 0, log: 'all good\n', versions: 'v22.1.0\n10.9.9\nVersion 5.9.3\n' });
    expect(ok).toMatchObject({ ok: true, exit_code: 0, seconds: 120, typecheck: true, log_bytes: 9 });
    expect(ok.log_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(ok.versions).toEqual({ node: 'v22.1.0', npm: '10.9.9', typescript: '5.9.3' });
    const bad = gateFacts({ cmd: DEFAULT_GATE, seconds: 5, exitCode: 2, log: 'error TS2322' });
    expect(bad.ok).toBe(false);
    expect(bad.exit_code).toBe(2);
    expect(gateFacts({ cmd: 'x', seconds: 1, exitCode: 'abc' }).ok).toBe(false);
  });

  it('parseVersions tolerates a missing compiler', () => {
    expect(parseVersions('v22.1.0\n10.9.9\n')).toEqual({ node: 'v22.1.0', npm: '10.9.9', typescript: null });
    expect(parseVersions('')).toEqual({ node: null, npm: null, typescript: null });
  });

  it('CLI facts reads the log and versions files', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gate-facts-'));
    try {
      writeFileSync(path.join(dir, 'log'), 'line\n');
      writeFileSync(path.join(dir, 'versions'), 'v22.0.0\n10.0.0\nVersion 5.9.3\n');
      const r = spawnSync(process.execPath, [gateCli, 'facts', '--cmd', DEFAULT_GATE, '--seconds', '7', '--exit', '0',
        '--log', path.join(dir, 'log'), '--versions', path.join(dir, 'versions')], { encoding: 'utf8' });
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, seconds: 7, log_bytes: 5, versions: { typescript: '5.9.3' } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('release-build.sh gate step', () => {
  const gateStart = script.indexOf('# 7. Gate:');
  const imagesStart = script.indexOf('# 8. Images:');

  it('runs the gate before the images are built and stops the build when it fails', () => {
    expect(gateStart).toBeGreaterThan(0);
    expect(imagesStart).toBeGreaterThan(gateStart);
    const gate = script.slice(gateStart, imagesStart);
    expect(gate).toContain('gate_rc=$?');
    expect(gate).toContain('if (( gate_rc != 0 )); then');
    expect(gate).toContain('die "gate failed: no images built, no manifest written"');
    // facts are written before the die, and the gate never falls through to docker build.
    expect(gate.indexOf('gate.mjs" facts')).toBeLessThan(gate.indexOf('die "gate failed'));
    expect(gate).not.toContain('docker build');
  });

  it('does not swallow the gate exit code in a pipeline', () => {
    const gate = script.slice(gateStart, imagesStart);
    expect(gate).not.toMatch(/docker run[^\n]*\|\s*tail/);
    expect(gate).toContain('> "$work/gate.log" 2>&1 || gate_rc=$?');
  });

  it('keeps the probe mode gate record', () => {
    expect(script).toContain('"cmd":"(probe: none)","ok":true');
  });
});

describe.skipIf(process.platform === 'win32')('the gate chain stops at a type error', () => {
  const dirs: string[] = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

  function project(source: string) {
    const dir = mkdtempSync(path.join(tmpdir(), 'gate-tsc-'));
    dirs.push(dir);
    mkdirSync(path.join(dir, 'lib'));
    writeFileSync(path.join(dir, 'lib/a.ts'), source);
    writeFileSync(path.join(dir, 'tsconfig.typecheck.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2020', module: 'esnext', moduleResolution: 'bundler' }, include: ['lib/**/*.ts'] }));
    return dir;
  }
  // Same shape as DEFAULT_GATE (steps joined by &&), with the install steps replaced by `true` and tsc by the repo's own.
  const chain = `true && true && node ${tsc} -p tsconfig.typecheck.json --noEmit && echo GATE_PASSED`;

  it('passes on clean code', () => {
    const r = spawnSync('sh', ['-c', chain], { cwd: project('export const a: number = 1;\n'), encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('GATE_PASSED');
  });

  it('fails with a deliberate TS2322 and never reports success', () => {
    const r = spawnSync('sh', ['-c', chain], { cwd: project('export const a: number = "x";\n'), encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('TS2322');
    expect(r.stdout).not.toContain('GATE_PASSED');
  });
});
