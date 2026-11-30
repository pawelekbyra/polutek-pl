// Quality gate that runs on the builder before any image is built (K06-P3). Pure helpers + a tiny CLI used by
// release-build.sh:   node gate.mjs default
//                     node gate.mjs facts --cmd <gate> --seconds <n> --exit <code> --log <file> --versions <file>
// Docs: docs/operations/RELEASE-PROCESS.md.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Same install + prisma client the Dockerfile uses, then the type check of the application and the admin panel
// (tsconfig.typecheck.json: app, lib, scripts, services, apps/admin; tests/ are not part of it). Any failing step
// stops the build before `docker build`.
export const DEFAULT_GATE = 'npm ci --no-audit --no-fund && npx prisma generate && npx tsc -p tsconfig.typecheck.json --noEmit';

/** True when the gate command contains a TypeScript compiler run (tsc or `npm run typecheck`). */
export function gateRunsTypecheck(cmd) {
  return /(^|[\s;&|])(npx\s+(--no-install\s+)?)?tsc(\s|$)/.test(cmd) || /npm\s+run\s+typecheck(\s|$)/.test(cmd);
}

/** The "versions" file is three lines: node -v, npm -v, tsc -v ("Version 5.x"). Missing lines become null. */
export function parseVersions(text) {
  const [node = '', npm = '', tsc = ''] = String(text ?? '').split(/\r?\n/).map((l) => l.trim());
  const ts = tsc.replace(/^Version\s+/i, '');
  return { node: node || null, npm: npm || null, typescript: ts || null };
}

/** Evidence stored in manifest.gate. `ok` is true only for exit code 0; the log itself is only referenced by hash. */
export function gateFacts({ cmd, seconds, exitCode, log = '', versions = '' }) {
  const exit = Number(exitCode);
  return {
    cmd,
    ok: exit === 0,
    exit_code: Number.isFinite(exit) ? exit : null,
    seconds: Number(seconds) || 0,
    typecheck: gateRunsTypecheck(cmd),
    log_sha256: createHash('sha256').update(log).digest('hex'),
    log_bytes: Buffer.byteLength(log),
    versions: parseVersions(versions),
  };
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1];
  return o;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'default') process.stdout.write(DEFAULT_GATE);
  else if (cmd === 'facts') {
    const a = args(rest);
    const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
    process.stdout.write(JSON.stringify(gateFacts({ cmd: a.cmd, seconds: a.seconds, exitCode: a.exit, log: read(a.log), versions: read(a.versions) })));
  } else { console.error('usage: gate.mjs default | facts --cmd C --seconds N --exit N --log F --versions F'); process.exit(2); }
}
