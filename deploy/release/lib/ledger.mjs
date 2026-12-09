#!/usr/bin/env node
// Release ledger (K06-P5): append-only JSON Lines file of release proofs, one hash-chained entry per line.
// Every entry names the previous entry's hash, so editing, deleting or reordering any line breaks the chain from that
// line on. No dependencies (Node 22). Callers take the lock (lib/common.sh: ledger), this file only reads and appends.
//
//   append --ledger FILE --type build|adopt --manifest FILE    record a manifest (build: release-build.sh; adopt: a
//                                                               manifest made before the ledger existed, by hand)
//   append --ledger FILE --type deploy|rollback [--manifest FILE] [--image REF] [--note TEXT]
//                                                               record what went live (release-deploy.sh, best effort)
//   verify --ledger FILE [--manifest FILE]                      whole chain intact; with --manifest: it is recorded
//                                                               (build/adopt) with the same sha256, tag, commit, images
//   head --ledger FILE                                          entries, head hash, anchor object name (K06-P7)
//   anchor-check --ledger FILE --listing FILE                   local chain vs the newest R2 anchor in the listing
//                                                               (exit 1 only on a mismatch; lib/common.sh: ledger_anchor_*)
// Docs: docs/operations/RELEASE-PROCESS.md ("Dowód wydania").
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LEDGER_SCHEMA = 'polutek-release-ledger/1';
export const GENESIS = '0'.repeat(64);
export const TYPES = Object.freeze(['build', 'adopt', 'deploy', 'rollback']);
const HEX64 = /^[a-f0-9]{64}$/;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** JSON with object keys sorted at every level: the bytes that are hashed do not depend on key order. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Hash of an entry = sha256 of its canonical form without the "hash" field. */
export function entryHash(entry) {
  const { hash: _ignored, ...rest } = entry;
  return sha256(canonical(rest));
}

/**
 * Check the whole chain. `text` is the file content. Returns { ok, errors, entries, head, count }.
 * Rules: every line is JSON; seq = 1, 2, 3 ...; prev = hash of the line before (GENESIS for the first);
 * hash = entryHash(entry); the file ends with a newline (a torn last line is an error, never silently skipped).
 */
export function verifyChain(text) {
  const errors = [];
  const entries = [];
  const src = String(text ?? '');
  if (src.length && !src.endsWith('\n')) errors.push('ledger does not end with a newline (torn last line?)');
  const lines = src.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  let prev = GENESIS;
  lines.forEach((line, i) => {
    const n = i + 1;
    let e;
    try { e = JSON.parse(line); } catch { errors.push(`line ${n}: not JSON`); prev = null; return; }
    if (e?.schema !== LEDGER_SCHEMA) errors.push(`line ${n}: unknown schema`);
    if (e?.seq !== n) errors.push(`line ${n}: seq ${e?.seq} (expected ${n})`);
    if (!TYPES.includes(e?.type)) errors.push(`line ${n}: unknown type ${e?.type}`);
    if (prev !== null && e?.prev !== prev) errors.push(`line ${n}: prev does not match the hash of line ${n - 1 || 'genesis'}`);
    if (!HEX64.test(e?.hash || '') || entryHash(e) !== e.hash) errors.push(`line ${n}: hash does not match its content`);
    entries.push(e);
    prev = e?.hash ?? null;
  });
  return { ok: errors.length === 0, errors, entries, count: entries.length, head: entries.length ? entries[entries.length - 1].hash : GENESIS };
}

/** Facts of a manifest that a ledger entry pins: sha256 of the exact file bytes, tag, commit, image IDs. */
export function manifestFacts(manifestBytes) {
  const m = JSON.parse(Buffer.from(manifestBytes).toString('utf8'));
  const images = Object.fromEntries(Object.entries(m.images || {}).map(([k, v]) => [k, v?.id ?? null]).sort(([a], [b]) => a.localeCompare(b)));
  return {
    manifest_sha256: sha256(manifestBytes),
    tag: m.tag ?? null,
    revision: m.revision ?? null,
    mode: m.mode ?? null,
    manifest_schema: m.schema ?? null,
    images,
    gates_ok: m.gates?.builder?.ok ?? m.gate?.ok ?? null,
    local_ci_ok: m.gates?.local_ci ? m.gates.local_ci.ok === true : null,
    // Fast path (ci-github.mjs): the ledger line names the GitHub run the CI verdict rests on. Absent for a local CI report.
    ...(m.gates?.local_ci?.source ? { ci_source: m.gates.local_ci.source, ci_run: m.gates.local_ci.run?.url ?? null, ci_base: m.gates.local_ci.base ?? null } : {}),
    // K06-P7: an emergency release without local CI carries its reason and time into the ledger line.
    override: m.override ? { kind: m.override.kind ?? null, reason: m.override.reason ?? null, at: m.override.at ?? null, by: m.override.by ?? null } : undefined,
  };
}

// ---------- off-server anchor (K06-P7) ----------
// After every append the head (seq + hash) is stored as an object `ledger-anchor/e<epoch>-<seq>-<hash>.json` in R2
// (bucket with a 14-day object lock: a written anchor cannot be changed or deleted from the server, so every anchor
// gets its own name). release-deploy.sh --check compares the local chain with the newest anchor of its epoch.
// Epoch = number in `<ledger>.epoch` (default 1). It goes up by one only when a broken ledger is deliberately
// rotated (RELEASE-PROCESS.md): the anchors of the old chain stay in R2 and no longer apply.
const ANCHOR_RE = /^e(\d{4})-(\d{8})-([a-f0-9]{64})\.json$/;

/** Object name of the anchor for entry `seq` with hash `hash` in ledger epoch `epoch`. */
export function anchorName(seq, hash, epoch = 1) {
  if (!Number.isInteger(seq) || seq < 1 || !HEX64.test(hash || '')) throw new Error('anchor needs seq >= 1 and a sha256 hash');
  if (!Number.isInteger(epoch) || epoch < 1 || epoch > 9999) throw new Error('anchor epoch must be 1..9999');
  return `e${String(epoch).padStart(4, '0')}-${String(seq).padStart(8, '0')}-${hash}.json`;
}

/** Anchors in a listing (one object name per line, other names ignored): newest of `epoch` and the highest epoch seen. */
export function newestAnchor(listing, epoch = 1) {
  let best = null;
  let maxEpoch = 0;
  for (const raw of String(listing ?? '').split(/\r?\n/)) {
    const m = ANCHOR_RE.exec(raw.trim().split('/').pop());
    if (!m) continue;
    const e = Number(m[1]);
    maxEpoch = Math.max(maxEpoch, e);
    if (e === epoch && (!best || Number(m[2]) > best.seq)) best = { epoch: e, seq: Number(m[2]), hash: m[3] };
  }
  return { anchor: best, maxEpoch };
}

/**
 * Local chain (verifyChain result) against the newest off-server anchor of its epoch.
 * status: "ok" (anchor = local head), "behind" (local chain has newer entries than the anchor: warning, the anchored
 * prefix matches), "none" (no anchor yet: warning), "mismatch" (the entry the anchor names differs, the local ledger
 * is shorter than the anchor, or R2 has anchors of a NEWER epoch: the ledger was rewritten, truncated or replaced).
 */
export function compareAnchor(chain, anchor, { epoch = 1, maxEpoch = 0 } = {}) {
  if (maxEpoch > epoch) {
    return { status: 'mismatch', message: `R2 has anchors of ledger epoch ${maxEpoch}, the local ledger is epoch ${epoch}: an older ledger was put back` };
  }
  if (!anchor) {
    const older = maxEpoch && maxEpoch < epoch ? ` (R2 has anchors of the rotated epoch ${maxEpoch} only)` : '';
    return { status: chain.count ? 'none' : 'ok', message: chain.count ? `no anchor in R2 for epoch ${epoch} yet${older}` : 'empty ledger, no anchor' };
  }
  if (anchor.seq > chain.count) {
    return { status: 'mismatch', message: `R2 anchor names entry ${anchor.seq}, the local ledger has only ${chain.count}: truncated or replaced` };
  }
  const local = chain.entries[anchor.seq - 1]?.hash;
  if (local !== anchor.hash) {
    return { status: 'mismatch', message: `entry ${anchor.seq}: local hash ${String(local).slice(0, 12)}... differs from the R2 anchor ${anchor.hash.slice(0, 12)}...: ledger rewritten` };
  }
  if (anchor.seq < chain.count) return { status: 'behind', message: `anchored up to entry ${anchor.seq} of ${chain.count}; newer entries not anchored yet` };
  return { status: 'ok', message: `local head = R2 anchor (entry ${anchor.seq})` };
}

/** Next entry after `chain` (result of verifyChain). Refuses to extend a broken chain. */
export function nextEntry(chain, { type, ts = new Date().toISOString(), ...fields }) {
  if (!chain.ok) throw new Error(`ledger chain is broken, not appending: ${chain.errors.join('; ')}`);
  if (!TYPES.includes(type)) throw new Error(`unknown entry type ${type}`);
  const entry = { schema: LEDGER_SCHEMA, seq: chain.count + 1, ts, type, ...fields, prev: chain.head };
  return { ...entry, hash: entryHash(entry) };
}

/** The build/adopt entry that records exactly this manifest, or an error text. */
export function findRecorded(chain, facts) {
  const hits = chain.entries.filter((e) => (e.type === 'build' || e.type === 'adopt') && e.manifest_sha256 === facts.manifest_sha256);
  if (!hits.length) {
    const sameTag = chain.entries.find((e) => (e.type === 'build' || e.type === 'adopt') && e.tag === facts.tag);
    return { error: sameTag
      ? `manifest of ${facts.tag} differs from the one recorded in ledger line ${sameTag.seq} (sha256 ${sameTag.manifest_sha256.slice(0, 12)}...): changed after the build`
      : `manifest ${facts.tag} (sha256 ${facts.manifest_sha256.slice(0, 12)}...) is not recorded in the ledger` };
  }
  const e = hits[0];
  const diffs = [];
  if (e.tag !== facts.tag) diffs.push('tag');
  if (e.revision !== facts.revision) diffs.push('revision');
  if (canonical(e.images) !== canonical(facts.images)) diffs.push('images');
  if (diffs.length) return { error: `ledger line ${e.seq} records this manifest with a different ${diffs.join(', ')}` };
  return { entry: e };
}

const readText = (f) => (f && existsSync(f) ? readFileSync(f, 'utf8') : '');

/** Epoch of the ledger (`<ledger>.epoch`, one integer; missing = 1). */
export function ledgerEpoch(ledgerFile) {
  const t = readText(`${ledgerFile}.epoch`).trim();
  if (!t) return 1;
  if (!/^\d{1,4}$/.test(t) || Number(t) < 1) throw new Error(`${ledgerFile}.epoch must hold one integer 1..9999`);
  return Number(t);
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1];
  return o;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = args(rest);
  if (!a.ledger) throw new Error('--ledger FILE is required');
  const chain = verifyChain(readText(a.ledger));
  if (cmd === 'append') {
    const fields = {};
    if (a.manifest) Object.assign(fields, manifestFacts(readFileSync(a.manifest)));
    if (['build', 'adopt'].includes(a.type)) {
      if (!a.manifest) throw new Error(`--type ${a.type} needs --manifest`);
      const side = `${a.manifest}.sha256`;
      const expected = existsSync(side) ? readFileSync(side, 'utf8').trim().split(/\s+/)[0] : '';
      if (expected !== fields.manifest_sha256) throw new Error('manifest does not match its .sha256 sidecar; not recording it');
      const dup = chain.entries.find((e) => (e.type === 'build' || e.type === 'adopt') && e.manifest_sha256 === fields.manifest_sha256);
      if (dup) { process.stdout.write(`${JSON.stringify({ ok: true, already: dup.seq, hash: dup.hash })}\n`); return; }
    }
    if (a.image) fields.image = a.image;
    if (a.note) fields.note = String(a.note).slice(0, 200);
    const entry = nextEntry(chain, { type: a.type, ...fields });
    // One write of one line (O_APPEND): never rewrites earlier lines.
    appendFileSync(a.ledger, `${JSON.stringify(entry)}\n`, { mode: 0o644, flag: 'a' });
    process.stdout.write(`${JSON.stringify({ ok: true, seq: entry.seq, hash: entry.hash })}\n`);
    return;
  }
  if (cmd === 'verify') {
    if (!chain.ok) throw new Error(`ledger chain is broken: ${chain.errors.join('; ')}`);
    const out = { ok: true, entries: chain.count, head: chain.head };
    if (a.manifest) {
      const found = findRecorded(chain, manifestFacts(readFileSync(a.manifest)));
      if (found.error) throw new Error(found.error);
      Object.assign(out, { recorded: { seq: found.entry.seq, type: found.entry.type, ts: found.entry.ts, hash: found.entry.hash,
        ...(found.entry.override ? { override: found.entry.override } : {}) } });
    }
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return;
  }
  if (cmd === 'head') {
    if (!chain.ok) throw new Error(`ledger chain is broken: ${chain.errors.join('; ')}`);
    const epoch = ledgerEpoch(a.ledger);
    process.stdout.write(`${JSON.stringify({ ok: true, entries: chain.count, head: chain.head, epoch, name: chain.count ? anchorName(chain.count, chain.head, epoch) : null })}\n`);
    return;
  }
  if (cmd === 'anchor-check') {
    // --listing FILE: object names under ledger-anchor/ (rclone lsf). Exit 0 for ok/behind/none, 1 for mismatch.
    if (!chain.ok) throw new Error(`ledger chain is broken: ${chain.errors.join('; ')}`);
    const epoch = ledgerEpoch(a.ledger);
    const { anchor, maxEpoch } = newestAnchor(readText(a.listing), epoch);
    const r = compareAnchor(chain, anchor, { epoch, maxEpoch });
    process.stdout.write(`${JSON.stringify({ ...r, anchor, epoch, entries: chain.count })}\n`);
    if (r.status === 'mismatch') process.exitCode = 1;
    return;
  }
  throw new Error(`unknown command '${cmd || ''}'`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { main(); } catch (e) { process.stderr.write(`[ledger] ERROR: ${e.message}\n`); process.exit(1); }
}
