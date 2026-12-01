#!/usr/bin/env node
/**
 * Documentation link check: every internal Markdown link and every repo path written in a code span
 * (`lib/...`, `docs/...`, `SERWEREK.md`) in the living docs must point at a file or directory tracked by git.
 *
 * Scope (living docs): CLAUDE.md, AGENTS.md, README.md, docs/** (without docs/audit/**, which holds frozen
 * historical reports), deploy/**.md, .github/**.md, .claude/**.md, scripts/**.md, odoo/README.md.
 * `--all` adds docs/audit/** (report only; historical reports may point at files that no longer exist).
 *
 * Skipped on purpose: external URLs, pure anchors, server paths (/opt/..., /etc/...), placeholders
 * (<tag>, *, {a,b}, ...). A line containing `docs-check:ignore` is skipped (for deliberate mentions of
 * removed files). Usage: node scripts/check-doc-links.mjs [--all] [--json]
 * Test: tests/unit/docs/doc-links.test.ts. Description: docs/README.md ("Kontrola linków").
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** All tracked files (posix paths) and every directory that contains one. */
export function loadTree(root = ROOT) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  const files = new Set(out.split('\0').filter(Boolean));
  const dirs = new Set();
  const basenames = new Set();
  for (const f of files) {
    basenames.add(path.posix.basename(f));
    let d = path.posix.dirname(f);
    while (d && d !== '.') {
      if (dirs.has(d)) break;
      dirs.add(d);
      d = path.posix.dirname(d);
    }
  }
  const topLevel = new Set([...files, ...dirs].map((p) => p.split('/')[0]));
  return { files, dirs, basenames, topLevel };
}

export function docFiles(tree, { all = false } = {}) {
  return [...tree.files]
    .filter((f) => f.endsWith('.md'))
    .filter((f) => {
      if (f.startsWith('docs/audit/')) return all;
      if (!f.includes('/')) return ['CLAUDE.md', 'AGENTS.md', 'README.md'].includes(f);
      return /^(docs|deploy|\.github|\.claude|scripts)\//.test(f) || f === 'odoo/README.md';
    })
    .sort();
}

const exists = (tree, p) => {
  const clean = p.replace(/\/+$/, '');
  return clean === '' || tree.files.has(clean) || tree.dirs.has(clean);
};

/**
 * A path in a code span may be written from the repo root, from the document's own directory, or from the
 * root of the second app (`apps/admin`, the panel docs name its files like `lib/actions/panel.ts`).
 */
const existsFromAnyBase = (tree, p, docDir) =>
  exists(tree, p) ||
  (docDir !== '.' && exists(tree, path.posix.join(docDir, p))) ||
  exists(tree, path.posix.join('apps/admin', p));

/** Paths ignored by git (local reports, caches) are legitimate to mention but never tracked. */
function filterIgnored(errors, root) {
  const candidates = [...new Set(errors.filter((e) => e.kind === 'path').map((e) => e.target))];
  if (!candidates.length) return errors;
  let ignored = new Set();
  try {
    const out = execFileSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: root, input: candidates.join('\n') });
    ignored = new Set(out.toString('utf8').split(/\r?\n/).filter(Boolean));
  } catch (err) {
    // exit 1 = nothing ignored
    if (err.stdout) ignored = new Set(err.stdout.toString('utf8').split(/\r?\n/).filter(Boolean));
  }
  return errors.filter((e) => !(e.kind === 'path' && ignored.has(e.target)));
}

const PLACEHOLDER = /[<>*{}$…\s]|\.\.\.|\|/;

/** Repo-looking path inside a code span: first segment is a tracked top-level entry. */
function codeSpanTarget(raw, tree) {
  let t = raw.trim().replace(/^\.\//, '');
  t = t.replace(/[:#](L?\d+.*)?$/, '').replace(/[,.;]+$/, '');
  while (t.endsWith(')') && (t.match(/\)/g) || []).length > (t.match(/\(/g) || []).length) t = t.slice(0, -1);
  if (!t || PLACEHOLDER.test(t) || t.startsWith('/') || t.startsWith('~') || t.includes('://')) return null;
  if (t.startsWith('-') || t.startsWith('@')) return null;
  if (!t.includes('/')) {
    // A bare Markdown file name (`SERWEREK.md`) must exist somewhere in the repo.
    return /^[A-Za-z0-9_.-]+\.md$/.test(t) ? { kind: 'basename', target: t } : null;
  }
  const first = t.split('/')[0];
  if (!tree.topLevel.has(first)) return null;
  if (/\.(tsbuildinfo)$/.test(t)) return null;
  return { kind: 'path', target: t };
}

export function checkFile(file, tree, root = ROOT) {
  const text = readFileSync(path.join(root, file), 'utf8');
  const errors = [];
  const dir = path.posix.dirname(file);
  // File-level opt-out for code-span paths (documents about other repositories or historical removal records).
  const skipPaths = text.includes('docs-check:skip-paths');
  let inFence = false;
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
    if (inFence || line.includes('docs-check:ignore')) return;
    const lineNo = i + 1;
    // 1. Markdown links [text](target) and images.
    for (const m of line.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = m[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue;
      const clean = decodeURIComponent(target.split('#')[0].split('?')[0]);
      if (!clean) continue;
      const resolved = clean.startsWith('/')
        ? clean.slice(1)
        : path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, clean));
      if (resolved.startsWith('..')) { errors.push({ file, line: lineNo, kind: 'link', target, reason: 'leaves the repository' }); continue; }
      if (!exists(tree, resolved)) errors.push({ file, line: lineNo, kind: 'link', target, reason: `missing: ${resolved}` });
    }
    // 2. Repo paths in code spans (outside links).
    if (skipPaths) return;
    for (const m of line.matchAll(/`([^`\n]+)`/g)) {
      const hit = codeSpanTarget(m[1], tree);
      if (!hit) continue;
      if (hit.kind === 'basename') {
        if (!tree.basenames.has(hit.target)) errors.push({ file, line: lineNo, kind: 'file', target: hit.target, reason: 'no tracked file with this name' });
      } else if (!existsFromAnyBase(tree, hit.target, dir)) {
        errors.push({ file, line: lineNo, kind: 'path', target: hit.target, reason: 'missing' });
      }
    }
  });
  return errors;
}

export function checkDocs({ all = false, root = ROOT } = {}) {
  const tree = loadTree(root);
  const files = docFiles(tree, { all });
  const errors = filterIgnored(files.flatMap((f) => checkFile(f, tree, root)), root);
  return { files, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const all = process.argv.includes('--all');
  const { files, errors } = checkDocs({ all });
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ files: files.length, errors }, null, 2));
  } else {
    for (const e of errors) console.log(`${e.file}:${e.line}  [${e.kind}] ${e.target}  (${e.reason})`);
    console.log(`\ndocs links: ${files.length} files, ${errors.length} problem(s)`);
  }
  process.exit(errors.length ? 1 : 0);
}
