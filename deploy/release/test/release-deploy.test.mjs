// Behaviour tests for release-deploy.sh (rollback safety, .env sync, manifest paths) and the stale work-dir cleanup
// of lib/common.sh. Run: node --test deploy/release/test/*.test.mjs
// Plain node:test + bash with a FAKE `docker` and `curl` on PATH (state in files): nothing touches real Docker,
// /opt/serwerek or Hetzner. Skipped where bash is missing (plain Windows) unless SERWEREK_BASH_TESTS=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const releaseDir = path.resolve(here, '..');
const deployScript = path.join(releaseDir, 'release-deploy.sh');
const hasBash = spawnSync('bash', ['-c', 'command -v flock readlink >/dev/null'], { encoding: 'utf8' }).status === 0;
const skip = !hasBash || (process.platform === 'win32' && process.env.SERWEREK_BASH_TESTS !== '1');
const REV = 'a'.repeat(40);

const FAKE_DOCKER = `#!/usr/bin/env bash
# fake docker: images in $FAKE_DIR/images, healthy images in $FAKE_DIR/healthy, running app image in $FAKE_DIR/running
F="$FAKE_DIR"
case "$1" in
  image)
    shift 2
    for r in "$@"; do grep -qxF -- "$r" "$F/images" || { [ -f "$F/inspect.json" ] && cat "$F/inspect.json"; exit 1; }; done
    if [ -f "$F/inspect.json" ]; then cat "$F/inspect.json"; else echo '[]'; fi; exit 0 ;;
  inspect)
    if [ "$4" = cid-admin ]; then img="$(cat "$F/admin-running" 2>/dev/null)"; else img="$(cat "$F/running" 2>/dev/null)"; fi
    case "$3" in *Health*) grep -qxF -- "$img" "$F/healthy" && echo healthy || echo unhealthy ;; *) echo running ;; esac
    exit 0 ;;
  build) echo "$*" >> "$F/builds"; exit 0 ;;
  images) grep "^$2:" "$F/images" | cut -d: -f2; exit 0 ;;   # docker images <repo> --format {{.Tag}}
  compose)
    shift; a="$*"
    case "$a" in
      *"up -d --no-deps app"*) echo "$APP_IMAGE" > "$F/running"; echo "$APP_IMAGE" >> "$F/starts" ;;
      *"up -d --no-deps admin"*) echo "$ADMIN_IMAGE" > "$F/admin-running"; echo "$ADMIN_IMAGE" >> "$F/admin-starts" ;;
      *"ps -q admin"*) echo cid-admin ;;
      *"ps -q"*) echo cid1 ;;
      *logs*) echo "fake app logs" ;;
      *) echo "$a" >> "$F/compose-other" ;;
    esac
    exit 0 ;;
esac
exit 0
`;
const FAKE_CURL = '#!/usr/bin/env bash\nprintf 200\n';
// fake rclone (K06-P7 ledger anchor): objects in $FAKE_DIR/r2; $FAKE_DIR/rclone-down makes every call fail like an
// unreachable R2. Each call is logged with whether the R2 key reached its environment (never its value).
const FAKE_RCLONE = `#!/usr/bin/env bash
F="$FAKE_DIR"; d="$F/r2"
echo "$1 \${RCLONE_CONFIG_R2_ACCESS_KEY_ID:+key-in-env}" >> "$F/rclone-calls"
[ -f "$F/rclone-down" ] && exit 1
case "$1" in
  lsf) [ -d "$d" ] || exit 3; inc=""; [ "$3" = --include ] && inc="$4"
    for f in $(ls "$d"); do if [ -z "$inc" ] || [ "$f" = "$inc" ]; then echo "$f"; fi; done; exit 0 ;;
  copyto) mkdir -p "$d"; n="$(basename "$3")"; [ -e "$d/$n" ] && exit 1; cp "$2" "$d/$n"; exit 0 ;;
esac
exit 1
`;

function sandbox({ images = [], healthy = [], state = {}, running = '' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'release-deploy-'));
  const app = path.join(dir, 'app');
  const fake = path.join(dir, 'fake');
  const bin = path.join(dir, 'bin');
  for (const d of [app, fake, bin, path.join(dir, 'rbhome')]) mkdirSync(d);
  writeFileSync(path.join(bin, 'docker'), FAKE_DOCKER); chmodSync(path.join(bin, 'docker'), 0o755);
  writeFileSync(path.join(bin, 'curl'), FAKE_CURL); chmodSync(path.join(bin, 'curl'), 0o755);
  writeFileSync(path.join(bin, 'rclone'), FAKE_RCLONE); chmodSync(path.join(bin, 'rclone'), 0o755);
  writeFileSync(path.join(fake, 'backup.env'), 'R2_ACCESS_KEY_ID=test-key\nR2_SECRET_ACCESS_KEY=test-secret\nR2_ENDPOINT=https://r2.invalid\n');
  writeFileSync(path.join(app, 'app.env'), 'X=1\n');
  writeFileSync(path.join(app, 'docker-compose.yml'), 'services: {}\n');
  writeFileSync(path.join(app, '.env'), 'SRH_TOKEN=keep-me\nAPP_IMAGE=stale:old\n');
  writeFileSync(path.join(fake, 'images'), `${images.join('\n')}\n`);
  writeFileSync(path.join(fake, 'healthy'), `${healthy.join('\n')}\n`);
  if (running) writeFileSync(path.join(fake, 'running'), `${running}\n`);
  for (const [f, v] of Object.entries(state)) writeFileSync(path.join(app, f), v);
  return { dir, app, fake, bin, rbhome: path.join(dir, 'rbhome') };
}

function run(sb, args, { cwd = sb.dir, env = {} } = {}) {
  const r = spawnSync('bash', [deployScript, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${sb.bin}${path.delimiter}${process.env.PATH}`,
      FAKE_DIR: sb.fake, APP_DIR: sb.app, RB_HOME: sb.rbhome, BACKUP_DIR: path.join(sb.dir, 'backups'),
      SERWEREK_COMMON: '/nonexistent', RELEASE_FOREGROUND: '1', HEALTH_TIMEOUT: '1', START_SETTLE: '0',
      RD_MIN_FREE_GB: '0', RD_BACKUP: 'dump', RD_PUBLIC_URL: 'http://127.0.0.1:9/health',
      RB_ANCHOR_ENV: path.join(sb.fake, 'backup.env'), RB_ANCHOR_REMOTE: 'R2:test-bucket/ledger-anchor', ...env,
    },
  });
  const rd = (f) => (existsSync(path.join(sb.app, f)) ? readFileSync(path.join(sb.app, f), 'utf8') : null);
  const fk = (f) => (existsSync(path.join(sb.fake, f)) ? readFileSync(path.join(sb.fake, f), 'utf8') : '');
  return { ...r, out: `${r.stdout}${r.stderr}`, rd, fk };
}

const done = (sb) => rmSync(sb.dir, { recursive: true, force: true });

test('rollback to a broken image: app goes back to the last healthy one, state unchanged, .env in step', { skip }, () => {
  const sb = sandbox({ images: ['app:good', 'app:bad'], healthy: ['app:good'], running: 'app:good',
    state: { '.current-image': 'app:good', '.previous-image': 'app:bad' } });
  try {
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /rollback to app:bad FAILED \(not healthy\); app is back on app:good \(healthy\)/);
    assert.equal(r.fk('starts'), 'app:bad\napp:good\n');
    assert.equal(r.fk('running').trim(), 'app:good');
    assert.equal(r.rd('.current-image'), 'app:good');
    assert.equal(r.rd('.previous-image'), 'app:bad');
    assert.match(r.rd('.env'), /^SRH_TOKEN=keep-me$/m);
    assert.match(r.rd('.env'), /^APP_IMAGE=app:good$/m);
    assert.doesNotMatch(r.rd('.env'), /stale:old/);
  } finally { done(sb); }
});

test('rollback when nothing is healthy any more: clear SITE DOWN message, exit 1', { skip }, () => {
  const sb = sandbox({ images: ['app:cur', 'app:bad'], healthy: [], running: 'app:cur',
    state: { '.current-image': 'app:cur', '.previous-image': 'app:bad' } });
  try {
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /no healthy image could be restored: SITE DOWN/);
    assert.equal(r.fk('starts'), 'app:bad\napp:cur\n');
  } finally { done(sb); }
});

test('rollback that works: promoted, .env written, exit 0', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old'], healthy: ['app:new', 'app:old'], running: 'app:new',
    state: { '.current-image': 'app:new', '.previous-image': 'app:old' } });
  try {
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK: rolled back to app:old/);
    assert.equal(r.rd('.current-image'), 'app:old');
    assert.match(r.rd('.env'), /^APP_IMAGE=app:old$/m);
  } finally { done(sb); }
});

test('rollback to an image that is not on the server changes nothing', { skip }, () => {
  const sb = sandbox({ images: ['app:cur'], healthy: ['app:cur'], running: 'app:cur',
    state: { '.current-image': 'app:cur', '.previous-image': 'app:gone' } });
  try {
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /image app:gone is not on this server/);
    assert.equal(r.fk('starts'), '');
    assert.match(r.rd('.env'), /APP_IMAGE=stale:old/, '.env untouched when no container was touched');
  } finally { done(sb); }
});

test('relative manifest path: missing file gives a message (was: exit 1, silent)', { skip }, () => {
  const sb = sandbox();
  try {
    const r = run(sb, ['rel/manifest.json', '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /no such manifest: rel\/manifest\.json \(from /);
  } finally { done(sb); }
});

test('relative manifest path is resolved against the current directory, not APP_DIR', { skip }, () => {
  const sb = sandbox();
  try {
    mkdirSync(path.join(sb.dir, 'rel'));
    writeFileSync(path.join(sb.dir, 'rel', 'manifest.json'), '{}\n');
    const r = run(sb, ['rel/manifest.json', '--check']);
    assert.equal(r.status, 1, r.out);
    // Reaching the verification means the path was found (no sidecar .sha256 here, so it must fail there).
    assert.match(r.out, /manifest\/images do not verify/);
    assert.doesNotMatch(r.out, /no such manifest/);
  } finally { done(sb); }
});

// A release as release-build.sh leaves it: manifest (schema /2, with proof) + sidecar, recorded in the ledger
// ($RB_HOME/ledger.jsonl) unless { record: false }.
function makeManifest(sb, tag, appRef, { record = true, admin = '', override = null, web = false, v = '1' } = {}) {
  const refs = web ? { app: appRef } : { app: appRef, migrator: 'mig:1', worker: `wrk:${v}`, collector: `col:${v}`, ...(admin ? { admin } : {}) };
  const inspect = Object.values(refs).map((ref, i) => ({ Id: `sha256:${String(i + 1).repeat(64)}`, RepoTags: [ref],
    Config: { Labels: { 'org.opencontainers.image.revision': REV } }, RootFS: { Layers: [] } }));
  const facts = path.join(sb.dir, `facts-${tag}`); mkdirSync(facts);
  writeFileSync(path.join(facts, 'meta.json'), JSON.stringify({ tag, revision: REV, mode: web ? 'web' : 'full', refs }));
  if (web) writeFileSync(path.join(facts, 'local-ci.json'), JSON.stringify({ ok: true, source: 'github-actions', web_only: true, base: 'b'.repeat(40), results: [1], run: { url: 'x' } }));
  writeFileSync(path.join(facts, 'inspect-builder.json'), JSON.stringify(inspect));
  writeFileSync(path.join(facts, 'inspect-server.json'), JSON.stringify(inspect));
  writeFileSync(path.join(facts, 'source.json'), JSON.stringify({ files: 1, archive_sha256: 'a'.repeat(64), git_archive: REV }));
  writeFileSync(path.join(facts, 'transfer.json'), JSON.stringify({ sha256: 'b'.repeat(64), compressed_bytes: 10 }));
  writeFileSync(path.join(facts, 'gate.json'), JSON.stringify({ cmd: 'true', ok: true, exit_code: 0, seconds: 0, log_sha256: 'c'.repeat(64) }));
  writeFileSync(path.join(sb.fake, 'inspect.json'), JSON.stringify(inspect));
  if (override) writeFileSync(path.join(facts, 'override.json'), JSON.stringify(override));
  const out = path.join(sb.rbhome, tag); mkdirSync(out, { recursive: true });
  const r = spawnSync('node', [path.join(releaseDir, 'lib', 'manifest.mjs'), 'create', '--facts', facts, '--out', path.join(out, 'manifest.json')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  if (record) {
    ledgerCli(sb, 'append', '--type', 'build', '--manifest', path.join(out, 'manifest.json'));
    anchorNow(sb);   // as release-build.sh does after its ledger line
  }
  return path.join(out, 'manifest.json');
}
// Store the current ledger head in the fake R2 (what ledger_anchor_push uploads).
function anchorNow(sb) {
  const h = JSON.parse(ledgerCli(sb, 'head'));
  mkdirSync(path.join(sb.fake, 'r2'), { recursive: true });
  writeFileSync(path.join(sb.fake, 'r2', h.name), `{"seq":${h.entries},"hash":"${h.head}"}\n`);
  return h;
}
const r2Objects = (sb) => (existsSync(path.join(sb.fake, 'r2')) ? readdirSync(path.join(sb.fake, 'r2')).sort() : []);

const ledgerFile = (sb) => path.join(sb.rbhome, 'ledger.jsonl');
function ledgerCli(sb, ...args) {
  const r = spawnSync('node', [path.join(releaseDir, 'lib', 'ledger.mjs'), ...args, '--ledger', ledgerFile(sb)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const ledgerTypes = (sb) => (existsSync(ledgerFile(sb)) ? readFileSync(ledgerFile(sb), 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l).type) : []);

test('deploy of a broken image: automatic rollback to the image that ran before, .env in step', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:old'], running: 'app:old',
    state: { '.current-image': 'app:old', '.previous-image': 'app:older' } });
  try {
    const m = makeManifest(sb, 'rel1', 'app:new');
    const r = run(sb, [m]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /release rel1 FAILED, rolled back to app:old/);
    assert.equal(r.fk('running').trim(), 'app:old');
    assert.equal(r.rd('.current-image'), 'app:old');
    assert.match(r.rd('.env'), /^APP_IMAGE=app:old$/m);
  } finally { done(sb); }
});

test('deploy that works writes .env from the state files (sync-env is automatic)', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:new', 'app:old'], running: 'app:old',
    state: { '.current-image': 'app:old' } });
  try {
    const m = makeManifest(sb, 'rel2', 'app:new');
    const r = run(sb, [path.relative(sb.dir, m)]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK: app:new is live/);
    const env = r.rd('.env');
    assert.match(env, /^SRH_TOKEN=keep-me$/m);
    assert.match(env, /^APP_IMAGE=app:new$/m);
    assert.match(env, /^MIGRATOR_IMAGE=mig:1$/m);
    assert.equal((env.match(/^APP_IMAGE=/gm) || []).length, 1);
  } finally { done(sb); }
});

test('--sync-env writes ADMIN_IMAGE too; without a panel state file the line is left out', { skip }, () => {
  const sb = sandbox({ state: { '.current-image': 'app:1', '.current-admin-image': 'polutek-admin:adm-1' } });
  try {
    writeFileSync(path.join(sb.app, '.env'), 'SRH_TOKEN=keep-me\nADMIN_IMAGE=polutek-admin:old\n');
    let r = run(sb, ['--sync-env']);
    assert.equal(r.status, 0, r.out);
    let env = r.rd('.env');
    assert.match(env, /^SRH_TOKEN=keep-me$/m);
    assert.match(env, /^APP_IMAGE=app:1$/m);
    assert.match(env, /^ADMIN_IMAGE=polutek-admin:adm-1$/m);
    assert.equal((env.match(/^ADMIN_IMAGE=/gm) || []).length, 1);
    assert.doesNotMatch(env, /:old/);
    rmSync(path.join(sb.app, '.current-admin-image'));
    r = run(sb, ['--sync-env']);
    assert.equal(r.status, 0, r.out);
    env = r.rd('.env');
    assert.doesNotMatch(env, /ADMIN_IMAGE/, 'a stale panel line is not kept when nothing is recorded');
    assert.match(env, /^SRH_TOKEN=keep-me$/m);
  } finally { done(sb); }
});

test('rollback keeps the panel line of .env in step with .current-admin-image', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old'], healthy: ['app:new', 'app:old'], running: 'app:new',
    state: { '.current-image': 'app:new', '.previous-image': 'app:old', '.current-admin-image': 'polutek-admin:adm-7' } });
  try {
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.rd('.env'), /^ADMIN_IMAGE=polutek-admin:adm-7$/m);
  } finally { done(sb); }
});

// A fake common.sh whose job_run appends "job status" to $FAKE_DIR/jobs (record_job sources $SERWEREK_COMMON).
function withTelemetry(sb) {
  const f = path.join(sb.dir, 'fake-common.sh');
  writeFileSync(f, 'job_run() { printf "%s %s\\n" "$1" "$2" >> "$FAKE_DIR/jobs"; }\n');
  return { SERWEREK_COMMON: f };
}

test('telemetry: --check is job "deploy-check", a rollback stays job "deploy"', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:new', 'app:old'], running: 'app:old',
    state: { '.current-image': 'app:old' } });
  try {
    const m = makeManifest(sb, 'rel3', 'app:new');
    const env = withTelemetry(sb);
    let r = run(sb, [m, '--check'], { env });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /CHECK ONLY: nothing changed/);
    assert.equal(r.fk('jobs'), 'deploy-check ok\n');
    assert.equal(r.rd('.current-image'), 'app:old', '--check changed nothing');
    rmSync(path.join(sb.fake, 'jobs'));
    // A check that fails (manifest does not verify) is a failed CHECK, not a failed deploy.
    writeFileSync(`${m}.sha256`, `${'0'.repeat(64)}  manifest.json\n`);
    r = run(sb, [m, '--check'], { env });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.fk('jobs'), 'deploy-check fail\n');
    rmSync(path.join(sb.fake, 'jobs'));
    r = run(sb, ['--rollback'], { env });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.fk('jobs'), 'deploy fail\n', 'a rollback is a deploy row, as before');
  } finally { done(sb); }
});

test('telemetry: a deploy that works is job "deploy"', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:new', 'app:old'], running: 'app:old',
    state: { '.current-image': 'app:old' } });
  try {
    const m = makeManifest(sb, 'rel4', 'app:new');
    const r = run(sb, [m], { env: withTelemetry(sb) });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.fk('jobs'), 'deploy ok\n');
  } finally { done(sb); }
});

// --rollback and the release pointers (.current-release / .previous-release under RB_HOME).
const ptr = (sb, f) => (existsSync(path.join(sb.rbhome, f)) ? readFileSync(path.join(sb.rbhome, f), 'utf8') : null);
const setPtr = (sb, f, v) => writeFileSync(path.join(sb.rbhome, f), v);
const twoReleases = (extra = {}) => sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'],
  healthy: ['app:new', 'app:old'], running: 'app:new', state: { '.current-image': 'app:new', '.previous-image': 'app:old', ...extra } });

test('rollback to a manifest moves .current-release to it and .previous-release to the release it left', { skip }, () => {
  const sb = twoReleases();
  try {
    const mNew = makeManifest(sb, 'relnew', 'app:new');
    const mOld = makeManifest(sb, 'relold', 'app:old');
    setPtr(sb, '.current-release', mNew);
    const r = run(sb, ['--rollback', mOld]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:old');
    assert.equal(ptr(sb, '.current-release'), mOld);
    assert.equal(ptr(sb, '.previous-release'), mNew);
  } finally { done(sb); }
});

test('rollback without an argument (target from .previous-release) swaps the pointers, a second one comes back', { skip }, () => {
  const sb = twoReleases();
  try {
    const mNew = makeManifest(sb, 'relnew', 'app:new');
    const mOld = makeManifest(sb, 'relold', 'app:old');
    setPtr(sb, '.current-release', mNew); setPtr(sb, '.previous-release', mOld);
    let r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(ptr(sb, '.current-release'), mOld);
    assert.equal(ptr(sb, '.previous-release'), mNew);
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:new');
    assert.equal(ptr(sb, '.current-release'), mNew);
    assert.equal(ptr(sb, '.previous-release'), mOld);
  } finally { done(sb); }
});

test('rollback to an image without a manifest (old deploy.sh) leaves no pointer on the release that no longer runs', { skip }, () => {
  // The field case of 25.11.2026: running release 50a04594 (manifest), previous image from the old deploy.sh (no manifest).
  const sb = twoReleases();
  try {
    const mNew = makeManifest(sb, 'relnew', 'app:new');
    setPtr(sb, '.current-release', mNew);
    let r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:old');
    assert.equal(ptr(sb, '.current-release'), null, 'no manifest runs now, so no pointer (it used to keep naming the old release)');
    assert.equal(ptr(sb, '.previous-release'), mNew);
    // A plain second `--rollback` must go back to the release it came from (before: back to the same image).
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:new');
    assert.equal(ptr(sb, '.current-release'), mNew);
  } finally { done(sb); }
});

test('rollback without an argument finds the manifest of the image by its app ref', { skip }, () => {
  const sb = twoReleases();
  try {
    const mNew = makeManifest(sb, 'relnew', 'app:new');
    const mOld = makeManifest(sb, 'relold', 'app:old');
    setPtr(sb, '.current-release', mNew); // no .previous-release: the target comes from .previous-image
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(ptr(sb, '.current-release'), mOld);
    assert.equal(ptr(sb, '.previous-release'), mNew);
  } finally { done(sb); }
});

test('failed rollback does not move the release pointers', { skip }, () => {
  const sb = sandbox({ images: ['app:new', 'app:bad', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:new'], running: 'app:new',
    state: { '.current-image': 'app:new', '.previous-image': 'app:bad' } });
  try {
    const mNew = makeManifest(sb, 'relnew', 'app:new');
    const mBad = makeManifest(sb, 'relbad', 'app:bad');
    setPtr(sb, '.current-release', mNew); setPtr(sb, '.previous-release', mBad);
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 1, r.out);
    assert.equal(ptr(sb, '.current-release'), mNew);
    assert.equal(ptr(sb, '.previous-release'), mBad);
  } finally { done(sb); }
});

test('clean_stale_workdirs: removes dirs of dead builds, keeps running and fresh ones', { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rb-work-'));
  try {
    const mk = (name, pid, oldHours = 0) => {
      const d = path.join(dir, `release-build.${name}`); mkdirSync(d);
      writeFileSync(path.join(d, 'id'), 'one-time key');
      if (pid !== undefined) writeFileSync(path.join(d, 'pid'), `${pid}\n`);
      if (oldHours) { const t = Date.now() / 1000 - oldHours * 3600; utimesSync(d, t, t); }
      return d;
    };
    const dead = mk('dead', 999999);
    const alive = mk('alive', process.pid);
    const oldNoPid = mk('oldnopid', undefined, 4);
    const freshNoPid = mk('freshnopid');
    const script = `. '${path.join(releaseDir, 'lib', 'common.sh')}'; clean_stale_workdirs "$@"`;
    const env = { ...process.env, RB_WORK_ROOT: dir };
    const dry = spawnSync('bash', ['-c', script, 'x', '--dry-run'], { encoding: 'utf8', env });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /stale work dir: .*release-build\.dead/);
    assert.ok(existsSync(dead), 'dry run deletes nothing');
    const r = spawnSync('bash', ['-c', script, 'x'], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(dead), false);
    assert.equal(existsSync(oldNoPid), false);
    assert.equal(existsSync(alive), true);
    assert.equal(existsSync(freshNoPid), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------- release proof: ledger checked by --check and deploy (K06-P5) ----------

const oneRelease = () => sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1'], healthy: ['app:new', 'app:old'],
  running: 'app:old', state: { '.current-image': 'app:old' } });

test('--check: a manifest that is not in the ledger is refused, nothing changes', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relx', 'app:new', { record: false });
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /is not recorded in the ledger/);
    assert.match(r.out, /release proof does not verify .*nothing changed/);
    r = run(sb, [m]);
    assert.equal(r.status, 1, r.out);
    assert.equal(r.fk('starts'), '', 'deploy refused before any container was touched');
    assert.equal(r.rd('.current-image'), 'app:old');
  } finally { done(sb); }
});

test('--check: recorded manifest passes and shows the proof; a tampered ledger is refused', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'rely', 'app:new');
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /ledger: \{"ok":true,"entries":1,.*"recorded":\{"seq":1,"type":"build"/);
    assert.match(r.out, /proof: 7 artifacts with sha256, builder gate ok=true, local CI not recorded/);
    writeFileSync(ledgerFile(sb), readFileSync(ledgerFile(sb), 'utf8').replace('"tag":"rely"', '"tag":"relz"'));
    r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /ledger chain is broken: line 1: hash does not match/);
  } finally { done(sb); }
});

test('a manifest rewritten after the build (with a fresh sidecar) is refused by the ledger', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relw', 'app:new');
    const forged = readFileSync(m, 'utf8').replace('"mode": "full"', '"mode": "full", "note": "x"');
    writeFileSync(m, forged);
    writeFileSync(`${m}.sha256`, `${createHash('sha256').update(forged).digest('hex')}  manifest.json\n`);
    const r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /differs from the one recorded in ledger line 1/);
  } finally { done(sb); }
});

test('deploy and rollback add ledger lines; a broken ledger never blocks a rollback', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relv', 'app:new');
    let r = run(sb, [m]);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(ledgerTypes(sb), ['build', 'deploy']);
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:old');
    assert.deepEqual(ledgerTypes(sb), ['build', 'deploy', 'rollback']);
    writeFileSync(ledgerFile(sb), 'broken\n');
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:new');
    assert.match(r.out, /WARN: ledger: rollback not recorded/);
  } finally { done(sb); }
});

test('a /1 manifest (built before the ledger) deploys after an explicit adopt line', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relold1', 'app:new', { record: false });
    const v1 = JSON.parse(readFileSync(m, 'utf8'));
    v1.schema = 'polutek-release-manifest/1'; delete v1.gates; delete v1.artifacts;
    const body = `${JSON.stringify(v1, null, 2)}\n`;
    writeFileSync(m, body); writeFileSync(`${m}.sha256`, `${createHash('sha256').update(body).digest('hex')}  manifest.json\n`);
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    ledgerCli(sb, 'append', '--type', 'adopt', '--manifest', m, '--note', 'built before K06-P5');
    r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /"type":"adopt"/);
    assert.match(r.out, /proof: schema \/1 \(built before K06-P5\)/);
  } finally { done(sb); }
});

// ---------- admin panel in the release process (K06-P6) ----------
// The REAL deploy/serwerek/deploy-admin.sh runs next to the fake docker (copied into the sandbox APP_DIR, as on the
// server), so the test covers the hand-off: inherited lock, no build, health, its own rollback, state files, .env.

const adminScript = path.resolve(releaseDir, '..', 'serwerek', 'deploy-admin.sh');
function panelSandbox({ healthy = ['app:new', 'app:old', 'polutek-admin:old', 'polutek-admin:relp'], images = [], state = {} } = {}) {
  const sb = sandbox({ images: ['app:new', 'app:old', 'mig:1', 'wrk:1', 'col:1', 'polutek-admin:old', 'polutek-admin:relp', ...images],
    healthy, running: 'app:old', state: { '.current-image': 'app:old', ...state } });
  writeFileSync(path.join(sb.app, 'deploy-admin.sh'), readFileSync(adminScript)); chmodSync(path.join(sb.app, 'deploy-admin.sh'), 0o755);
  writeFileSync(path.join(sb.app, 'admin.env'), 'X=1\n'); chmodSync(path.join(sb.app, 'admin.env'), 0o600);
  writeFileSync(path.join(sb.fake, 'admin-running'), `${state['.current-admin-image'] || ''}\n`);
  return sb;
}
const panelEnv = (sb, extra = {}) => ({ env: { HOST_STATUS_DIR: path.join(sb.dir, 'host-status'), ...extra } });

test('panel: a release with a panel image updates the deployed panel through deploy-admin.sh (no build)', { skip }, () => {
  const sb = panelSandbox({ state: { '.current-admin-image': 'polutek-admin:old' } });
  try {
    const m = makeManifest(sb, 'relp', 'app:new', { admin: 'polutek-admin:relp' });
    const r = run(sb, [m], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /panel: polutek-admin:relp is live/);
    assert.match(r.out, /OK: app:new is live/);
    assert.doesNotMatch(r.out, /WITH WARNINGS/);
    assert.equal(r.fk('admin-running').trim(), 'polutek-admin:relp');
    assert.equal(r.rd('.current-admin-image'), 'polutek-admin:relp');
    assert.equal(r.rd('.previous-admin-image'), 'polutek-admin:old');
    assert.match(r.rd('.env'), /^ADMIN_IMAGE=polutek-admin:relp$/m);
    assert.equal(r.fk('builds'), '', 'nothing is built on the server');
  } finally { done(sb); }
});

test('panel: an unhealthy new panel goes back to the old one; the release stays OK with a warning', { skip }, () => {
  const sb = panelSandbox({ healthy: ['app:new', 'app:old', 'polutek-admin:old'], state: { '.current-admin-image': 'polutek-admin:old' } });
  try {
    const m = makeManifest(sb, 'relp', 'app:new', { admin: 'polutek-admin:relp' });
    const r = run(sb, [m], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK \(WITH WARNINGS\): app:new is live: panel not updated/);
    assert.equal(r.rd('.current-image'), 'app:new', 'the site release is not undone by the panel');
    assert.equal(r.fk('admin-starts'), 'polutek-admin:relp\npolutek-admin:old\n');
    assert.equal(r.fk('admin-running').trim(), 'polutek-admin:old');
    assert.equal(r.rd('.current-admin-image'), 'polutek-admin:old');
    assert.match(r.rd('.env'), /^ADMIN_IMAGE=polutek-admin:old$/m);
  } finally { done(sb); }
});

test('panel: not deployed here (auto) or RD_ADMIN=0 -> untouched; RD_ADMIN=1 starts it', { skip }, () => {
  const sb = panelSandbox();
  try {
    const m = makeManifest(sb, 'relp', 'app:new', { admin: 'polutek-admin:relp' });
    let r = run(sb, [m], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /panel: not deployed on this server/);
    assert.equal(r.fk('admin-starts'), '');
    r = run(sb, ['--rollback'], panelEnv(sb));   // back to app:old, then deploy again with RD_ADMIN=0 / 1
    assert.equal(r.status, 0, r.out);
    r = run(sb, [m], panelEnv(sb, { RD_ADMIN: '0' }));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /panel: RD_ADMIN=0, not touched/);
    assert.equal(r.fk('admin-starts'), '');
    r = run(sb, ['--rollback'], panelEnv(sb));
    r = run(sb, [m], panelEnv(sb, { RD_ADMIN: '1' }));
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-admin-image'), 'polutek-admin:relp');
  } finally { done(sb); }
});

test('panel: a release without a panel image (built before K06-P6 or RB_ADMIN=0) leaves the panel alone', { skip }, () => {
  const sb = panelSandbox({ state: { '.current-admin-image': 'polutek-admin:old' } });
  try {
    const m = makeManifest(sb, 'relq', 'app:new');
    const r = run(sb, [m], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /panel: not part of this release/);
    assert.equal(r.fk('admin-starts'), '');
    assert.match(r.rd('.env'), /^ADMIN_IMAGE=polutek-admin:old$/m);
  } finally { done(sb); }
});

test('panel: --rollback <manifest> takes the panel back to its image; --rollback without one does not touch it', { skip }, () => {
  const sb = panelSandbox({ state: { '.current-admin-image': 'polutek-admin:relp', '.previous-image': 'app:old' } });
  try {
    writeFileSync(path.join(sb.fake, 'running'), 'app:new\n');
    writeFileSync(path.join(sb.app, '.current-image'), 'app:new');
    const mOld = makeManifest(sb, 'relold', 'app:old', { admin: 'polutek-admin:old' });
    let r = run(sb, ['--rollback'], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /panel: not touched \(rollback without a manifest/);
    assert.equal(r.fk('admin-starts'), '');
    r = run(sb, ['--rollback', mOld], panelEnv(sb));
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-admin-image'), 'polutek-admin:old');
    assert.equal(r.fk('admin-running').trim(), 'polutek-admin:old');
  } finally { done(sb); }
});

test('deploy-admin.sh ADMIN_NO_BUILD=1: a missing image is an error, nothing is built or started', { skip }, () => {
  const sb = panelSandbox({ state: { '.current-admin-image': 'polutek-admin:old' } });
  try {
    mkdirSync(path.join(sb.app, 'src'));
    const r = spawnSync('bash', [path.join(sb.app, 'deploy-admin.sh'), 'missing'], { encoding: 'utf8',
      env: { ...process.env, PATH: `${sb.bin}${path.delimiter}${process.env.PATH}`, FAKE_DIR: sb.fake, ADMIN_NO_BUILD: '1',
        HOST_STATUS_DIR: path.join(sb.dir, 'host-status') } });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /not on this server and ADMIN_NO_BUILD=1/);
    assert.equal(existsSync(path.join(sb.fake, 'builds')), false);
    assert.equal(existsSync(path.join(sb.fake, 'admin-starts')), false);
  } finally { done(sb); }
});

// ---------- K06-P7: off-server anchor of the ledger head (R2) and the no-CI override ----------

test('anchor: deploy and rollback store every new head in R2 with the R2 key from backup.env (never printed)', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'rela', 'app:new');
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /anchor: local head = R2 anchor \(entry 1\)/);
    r = run(sb, [m]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK: app:new is live/);
    assert.match(r.out, /anchor: e0001-00000002-[a-f0-9]{64}\.json stored in R2/);
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r2Objects(sb).map((n) => n.slice(0, 14)), ['e0001-00000001', 'e0001-00000002', 'e0001-00000003']);
    assert.match(r.fk('rclone-calls'), /^lsf key-in-env$/m, 'credentials reach rclone through its environment');
    assert.doesNotMatch(r.out, /test-key|test-secret/, 'R2 credentials are never printed');
  } finally { done(sb); }
});

test('anchor: a ledger rewritten after the anchor (or truncated) stops deploy and --check; nothing changes', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relb', 'app:new');
    // root rewrites the whole ledger with fresh, self-consistent hashes (same build line, another timestamp)
    const line = JSON.parse(readFileSync(ledgerFile(sb), 'utf8'));
    rmSync(ledgerFile(sb));
    ledgerCli(sb, 'append', '--type', 'build', '--manifest', m);
    assert.notEqual(JSON.parse(readFileSync(ledgerFile(sb), 'utf8')).hash, line.hash);
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /anchor: MISMATCH: entry 1: local hash .* differs from the R2 anchor .*ledger rewritten; nothing changed/);
    r = run(sb, [m]);
    assert.equal(r.status, 1, r.out);
    assert.equal(r.fk('starts'), '', 'refused before any container was touched');
    // truncated ledger: the anchor names an entry the local file no longer has
    rmSync(path.join(sb.fake, 'r2'), { recursive: true });
    anchorNow(sb);
    ledgerCli(sb, 'append', '--type', 'deploy', '--manifest', m, '--image', 'app:new');
    anchorNow(sb);
    writeFileSync(ledgerFile(sb), `${readFileSync(ledgerFile(sb), 'utf8').split('\n')[0]}\n`);
    r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /R2 anchor names entry 2, the local ledger has only 1: truncated or replaced/);
  } finally { done(sb); }
});

test('anchor: R2 unreachable or no anchor yet is a warning for --check and deploy, and never blocks a rollback', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relc', 'app:new');
    writeFileSync(path.join(sb.fake, 'rclone-down'), '');
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /WARN: anchor: R2 not reachable \(exit 1\), local chain NOT compared/);
    assert.match(r.out, /CHECK ONLY: nothing changed \(warnings: ledger anchor\)/);
    r = run(sb, [m]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /WARN: anchor: e0001-00000002-.* NOT stored in R2/);
    assert.match(r.out, /OK \(WITH WARNINGS\): app:new is live: .*ledger anchor/);
    r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK: rolled back to app:old/);
    rmSync(path.join(sb.fake, 'rclone-down'));
    rmSync(path.join(sb.fake, 'r2'), { recursive: true });
    r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /WARN: anchor: no anchor in R2 for epoch 1 yet/);
    // RB_ANCHOR=0 (other hosts): not compared, said so
    r = run(sb, [m, '--check'], { env: { RB_ANCHOR: '0' } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /anchor: off \(RB_ANCHOR=0\), not compared/);
  } finally { done(sb); }
});

test('anchor: a rotated ledger (epoch 2) ignores the old anchors; putting the old ledger back is a mismatch', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'reld', 'app:new');   // epoch 1, anchored
    const old = readFileSync(ledgerFile(sb), 'utf8');
    rmSync(ledgerFile(sb));
    writeFileSync(`${ledgerFile(sb)}.epoch`, '2\n');
    ledgerCli(sb, 'append', '--type', 'adopt', '--manifest', m, '--note', 'new chain after rotation');
    let r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /no anchor in R2 for epoch 2 yet \(R2 has anchors of the rotated epoch 1 only\)/);
    anchorNow(sb);
    r = run(sb, [m, '--check']);
    assert.match(r.out, /anchor: local head = R2 anchor/);
    writeFileSync(ledgerFile(sb), old); writeFileSync(`${ledgerFile(sb)}.epoch`, '1\n');
    r = run(sb, [m, '--check']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /R2 has anchors of ledger epoch 2, the local ledger is epoch 1/);
  } finally { done(sb); }
});

test('override: a manifest built with RB_ALLOW_NO_CI=1 is visible in --check (reason, time, who) and in the ledger', { skip }, () => {
  const sb = oneRelease();
  try {
    const override = { kind: 'no_local_ci', reason: 'hotfix: payment outage', at: '2026-12-01T12:00:00.000Z', by: 'root', report_error: 'no local CI report (RB_CI_REPORT)' };
    const m = makeManifest(sb, 'rele', 'app:new', { override });
    const entry = JSON.parse(readFileSync(ledgerFile(sb), 'utf8'));
    assert.deepEqual(entry.override, { kind: 'no_local_ci', reason: 'hotfix: payment outage', at: '2026-12-01T12:00:00.000Z', by: 'root' });
    const r = run(sb, [m, '--check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /local CI NONE \(override\)/);
    assert.match(r.out, /WARN: OVERRIDE: built WITHOUT a valid local CI report \(by root at 2026-12-01T12:00:00.000Z: hotfix: payment outage\)/);
    assert.match(r.out, /CHECK ONLY: nothing changed \(warnings: built without local CI\)/);
  } finally { done(sb); }
});

// ---------- release-ledger.sh and release-install.sh (K06-P7) ----------

function tool(sb, script, args, env = {}) {
  const r = spawnSync('bash', [path.join(releaseDir, script), ...args], { cwd: sb.dir, encoding: 'utf8',
    env: { ...process.env, PATH: `${sb.bin}${path.delimiter}${process.env.PATH}`, FAKE_DIR: sb.fake, RB_HOME: sb.rbhome,
      RB_ANCHOR_ENV: path.join(sb.fake, 'backup.env'), RB_ANCHOR_REMOTE: 'R2:test-bucket/ledger-anchor', ...env } });
  return { ...r, out: `${r.stdout}${r.stderr}` };
}

test('release-ledger.sh adopt: records a manifest from before the ledger once, anchors it; verify/anchor-check', { skip }, () => {
  const sb = oneRelease();
  try {
    const m = makeManifest(sb, 'relf', 'app:new', { record: false });
    let r = tool(sb, 'release-ledger.sh', ['adopt', m, 'sprzed K06-P5']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /"seq":1/);
    assert.match(r.out, /anchor: e0001-00000001-.* stored in R2/);
    r = tool(sb, 'release-ledger.sh', ['adopt', m]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /"already":1/);
    assert.match(r.out, /already in R2/);
    assert.deepEqual(ledgerTypes(sb), ['adopt']);
    assert.match(readFileSync(ledgerFile(sb), 'utf8'), /"note":"sprzed K06-P5"/);
    r = tool(sb, 'release-ledger.sh', ['verify', m]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /"recorded":\{"seq":1,"type":"adopt"/);
    r = tool(sb, 'release-ledger.sh', ['anchor-check']);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /local head = R2 anchor/);
  } finally { done(sb); }
});

test('release-install.sh: copies the tools (old copy kept), creates the ledger and makes it append-only', { skip }, () => {
  const sb = sandbox();
  try {
    writeFileSync(path.join(sb.bin, 'chattr'), '#!/usr/bin/env bash\necho "$*" >> "$FAKE_DIR/chattr"\n'); chmodSync(path.join(sb.bin, 'chattr'), 0o755);
    writeFileSync(path.join(sb.bin, 'lsattr'), '#!/usr/bin/env bash\necho "-----a--------e------- $1"\n'); chmodSync(path.join(sb.bin, 'lsattr'), 0o755);
    const dst = path.join(sb.rbhome, 'tools', 'deploy', 'release');
    mkdirSync(dst, { recursive: true }); writeFileSync(path.join(dst, 'old.txt'), 'x');
    const r = tool(sb, 'release-install.sh', [dst]);
    assert.equal(r.status, 0, r.out);
    assert.ok(existsSync(path.join(dst, 'lib', 'ledger.mjs')));
    assert.ok(existsSync(path.join(dst, 'release-ledger.sh')));
    assert.match(r.out, /previous tools kept in .*release\.bak-\d{14}/);
    assert.equal(readFileSync(ledgerFile(sb), 'utf8'), '', 'empty ledger created');
    assert.equal(readFileSync(path.join(sb.fake, 'chattr'), 'utf8'), `+a ${ledgerFile(sb)}\n`);
    assert.match(r.out, /append only \(lift for a rotation: chattr -a/);
    assert.match(r.out, /"entries":0/);
  } finally { done(sb); }
});

// ---------- release-build.sh: local CI is mandatory (K06-P7) ----------
// Runs the real script up to the first Hetzner call: there is no token (RB_TOKEN_FILE missing), so a build that passes
// the CI check stops at "HETZNER_API_TOKEN not found" without any network call; a refused build stops before that.

function buildSandbox() {
  const sb = sandbox();
  const repo = path.join(sb.dir, 'repo');
  mkdirSync(repo);
  const git = (...a) => { const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const head = git('rev-parse', 'HEAD');
  writeFileSync(path.join(sb.dir, 'build.env'), 'NEXT_PUBLIC_APP_NAME=x\n');
  const gates = ['prisma', 'ci-parity', 'migrations', 'unit', 'typecheck', 'typecheck-all', 'lint', 'architecture', 'hotspots',
    'strict-escapes', 'env', 'audit', 'postgres'];
  const report = (over = {}) => ({ ok: true, head, tree, dirty: false, options: { build: true, only: [], skip: [] },
    results: gates.map((id) => (id === 'postgres' ? { id, status: 'SKIP', skipKind: 'env' } : { id, status: 'PASS' })), ...over });
  return { ...sb, repo, tree, report };
}
function build(sb, env = {}, args = ['main']) {
  const r = spawnSync('bash', [path.join(releaseDir, 'release-build.sh'), ...args], { cwd: sb.dir, encoding: 'utf8',
    env: { ...process.env, PATH: `${sb.bin}${path.delimiter}${process.env.PATH}`, FAKE_DIR: sb.fake, RB_HOME: sb.rbhome,
      RB_REPO: sb.repo, RB_FETCH: '0', RB_ALLOW_NOT_MAIN: '1', RB_MIN_FREE_GB: '0', RB_PROD_IP: '192.0.2.1',
      RB_BUILD_ENV: path.join(sb.dir, 'build.env'), RB_TOKEN_FILE: path.join(sb.dir, 'no-token'), RB_WORK_ROOT: sb.dir,
      RELEASE_FOREGROUND: '1', SERWEREK_COMMON: '/nonexistent', RB_ANCHOR: '0', RB_CI_REPORT: '', RB_ALLOW_NO_CI: '',
      RB_NO_CI_REASON: '', RB_CI_STRICT: '', ...env } });
  return { ...r, out: `${r.stdout}${r.stderr}` };
}
const writeReport = (sb, name, rep) => { const f = path.join(sb.dir, name); writeFileSync(f, JSON.stringify(rep)); return f; };

test('release-build.sh refuses a full build without a valid local CI report, before any Hetzner call', { skip }, () => {
  const sb = buildSandbox();
  try {
    let r = build(sb);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /no local CI report \(RB_CI_REPORT\).*emergency only: RB_ALLOW_NO_CI=1/);
    assert.match(r.out, /no valid local CI for this release .*nothing built/);
    assert.doesNotMatch(r.out, /gc: removing|HETZNER_API_TOKEN/, 'refused before the API is called');
    const skipTc = sb.report().results.map((x) => (x.id === 'typecheck-all' ? { id: x.id, status: 'SKIP' } : x));
    for (const [name, rep, why] of [
      ['other-tree.json', sb.report({ tree: 'f'.repeat(40) }), /ran on tree ffffffffffff/],
      ['dirty.json', sb.report({ dirty: true }), /dirty worktree/],
      ['failed.json', sb.report({ ok: false, failed: ['lint'] }), /did not pass \(failed: lint\)/],
      ['narrowed.json', sb.report({ options: { only: ['unit'], skip: [] } }), /narrowed \(--only\)/],
      ['skipped.json', sb.report({ results: skipTc }), /without PASS: typecheck-all \(SKIP\)/],
    ]) {
      r = build(sb, { RB_CI_REPORT: writeReport(sb, name, rep) });
      assert.equal(r.status, 1, `${name}: ${r.out}`);
      assert.match(r.out, why, name);
      assert.doesNotMatch(r.out, /gc: removing/);
    }
    // RB_CI_STRICT=1: the postgres SKIP (no Docker) is not enough any more
    r = build(sb, { RB_CI_REPORT: writeReport(sb, 'ok.json', sb.report()), RB_CI_STRICT: '1' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /without PASS: postgres \(SKIP\)/);
  } finally { done(sb); }
});

test('release-build.sh accepts a valid report (also found by tree in ci-reports/) and goes on to the builder', { skip }, () => {
  const sb = buildSandbox();
  try {
    let r = build(sb, { RB_CI_REPORT: writeReport(sb, 'ok.json', sb.report()) });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /local CI: \{"ok":true,"local_ci":\{.*"skipped":\["postgres"\]/);
    assert.match(r.out, /gc: removing expired builders/);
    assert.match(r.out, /HETZNER_API_TOKEN not found/, 'stopped only at the (missing) Hetzner token');
    mkdirSync(path.join(sb.rbhome, 'ci-reports'));
    writeFileSync(path.join(sb.rbhome, 'ci-reports', `${sb.tree}.json`), JSON.stringify(sb.report()));
    r = build(sb);
    assert.match(r.out, new RegExp(`local CI report found for tree ${sb.tree.slice(0, 12)}`));
    assert.match(r.out, /local CI: \{"ok":true/);
  } finally { done(sb); }
});

test('release-build.sh RB_ALLOW_NO_CI=1: needs a reason; then the override is logged; a probe needs no report', { skip }, () => {
  const sb = buildSandbox();
  try {
    let r = build(sb, { RB_ALLOW_NO_CI: '1' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /RB_ALLOW_NO_CI=1 needs RB_NO_CI_REASON/);
    r = build(sb, { RB_ALLOW_NO_CI: '1', RB_NO_CI_REASON: 'payment outage, CI machine down' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /WARN: OVERRIDE \(RB_ALLOW_NO_CI=1\): released WITHOUT a valid local CI report.*"reason":"payment outage, CI machine down"/);
    assert.match(r.out, /HETZNER_API_TOKEN not found/);
    r = build(sb, {}, ['main', '--probe']);
    assert.match(r.out, /probe: no local CI needed/);
  } finally { done(sb); }
});

test('web-only release: only the app is restarted, no migrations, encoder and collector state untouched', { skip }, () => {
  const base = `app:${'b'.repeat(8)}-b1`;
  const sb = sandbox({ images: ['app:new', base, 'wrk:0', 'col:0'], healthy: ['app:new', base], running: base,
    state: { '.current-image': base, '.current-worker-image': 'wrk:0', '.current-collector-image': 'col:0', '.current-migrator-image': 'mig:0' } });
  try {
    const m = makeManifest(sb, 'web1', 'app:new', { web: true });
    const r = run(sb, [m]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /web-only release: no migrations/);
    assert.equal(r.rd('.current-worker-image'), 'wrk:0');
    assert.equal(r.rd('.current-migrator-image'), 'mig:0');
    assert.match(r.rd('.env'), /^ENCODER_IMAGE=wrk:0$/m);
    assert.doesNotMatch(r.fk('compose-other'), /migrat|encoder|collector/);
  } finally { done(sb); }
});

// --rollback and the services (encoder / collector / panel) across web-only releases.
const svcImages = ['app:f1', 'app:w1', 'app:f2', 'mig:1', 'wrk:1', 'col:1', 'wrk:2', 'col:2'];
const svc = (sb) => ['.current-worker-image', '.current-collector-image'].map((f) => readFileSync(path.join(sb.app, f), 'utf8'));
function f1w1f2(sb) {
  return { f1: makeManifest(sb, 'f1', 'app:f1'), w1: makeManifest(sb, 'w1', 'app:w1', { web: true }), f2: makeManifest(sb, 'f2', 'app:f2', { v: '2' }) };
}
const onF2 = (extra = {}) => sandbox({ images: svcImages, healthy: svcImages, running: 'app:f2', state: {
  '.current-image': 'app:f2', '.previous-image': 'app:w1', '.current-worker-image': 'wrk:2', '.previous-worker-image': 'wrk:1',
  '.current-collector-image': 'col:2', '.previous-collector-image': 'col:1', ...extra } });
function withWorkerEnv(sb) { for (const f of ['worker.env', 'collector.env']) writeFileSync(path.join(sb.app, f), 'X=1\n'); }

test('rollback from a full release to a web-only one takes encoder and collector back too', { skip }, () => {
  const sb = onF2();
  try {
    withWorkerEnv(sb);
    const m = f1w1f2(sb);
    setPtr(sb, '.current-release', m.f2); setPtr(sb, '.previous-release', m.w1);
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:w1');
    assert.deepEqual(svc(sb), ['wrk:1', 'col:1']);
  } finally { done(sb); }
});

test('rollback to a web-only release: a service the running release never brought up stays on the current image', { skip }, () => {
  const sb = onF2({ '.current-worker-image': 'wrk:1', '.previous-worker-image': 'wrk:0' });
  try {
    withWorkerEnv(sb);
    const m = f1w1f2(sb);
    setPtr(sb, '.current-release', m.f2); setPtr(sb, '.previous-release', m.w1);
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(svc(sb), ['wrk:1', 'col:1']);
  } finally { done(sb); }
});

test('a deploy notes the services of the outgoing release; a later rollback to it uses them', { skip }, () => {
  const sb = sandbox({ images: [...svcImages, 'app:f3', 'wrk:3', 'col:3'], healthy: [...svcImages, 'app:f3'], running: 'app:w1',
    state: { '.current-image': 'app:w1', '.current-worker-image': 'wrk:1', '.current-collector-image': 'col:1' } });
  try {
    withWorkerEnv(sb);
    const m = f1w1f2(sb);
    setPtr(sb, '.current-release', m.w1);
    let r = run(sb, [m.f2]);
    assert.equal(r.status, 0, r.out);
    const f3 = makeManifest(sb, 'f3', 'app:f3', { v: '3' });
    r = run(sb, [f3]);
    assert.equal(r.status, 0, r.out);
    // Two releases back: .previous-* would say wrk:2, the note next to w1 says wrk:1.
    r = run(sb, ['--rollback', m.w1]);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(svc(sb), ['wrk:1', 'col:1']);
  } finally { done(sb); }
});

test('rollback after the old deploy.sh goes back one step, not two', { skip }, () => {
  const sb = sandbox({ images: ['app:r1', 'app:r2', 'app:x'], healthy: ['app:r1', 'app:r2', 'app:x'], running: 'app:x',
    state: { '.current-image': 'app:x', '.previous-image': 'app:r2' } });
  try {
    const r1 = makeManifest(sb, 'r1', 'app:r1', { web: true });
    const r2 = makeManifest(sb, 'r2', 'app:r2', { web: true });
    setPtr(sb, '.current-release', r2); setPtr(sb, '.previous-release', r1);
    const r = run(sb, ['--rollback']);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.rd('.current-image'), 'app:r2');
  } finally { done(sb); }
});

test('GitHub CI verdict: a tag of the old deploy.sh (longer sha, no -b) matches the running revision, another sha does not', { skip }, () => {
  for (const [prev, status] of [['polutek-app:bbbbbbbbbbbb', 0], ['polutek-app:cccccccc-b1', 1]]) {
    const sb = sandbox({ images: ['app:new', prev], healthy: ['app:new', prev], running: prev, state: { '.current-image': prev } });
    try {
      const r = run(sb, [makeManifest(sb, 'relweb', 'app:new', { web: true })]);
      assert.equal(r.status, status, r.out);
    } finally { done(sb); }
  }
});
