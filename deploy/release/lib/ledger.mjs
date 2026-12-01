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
  };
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

const readText = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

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
      Object.assign(out, { recorded: { seq: found.entry.seq, type: found.entry.type, ts: found.entry.ts, hash: found.entry.hash } });
    }
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return;
  }
  throw new Error(`unknown command '${cmd || ''}'`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { main(); } catch (e) { process.stderr.write(`[ledger] ERROR: ${e.message}\n`); process.exit(1); }
}
