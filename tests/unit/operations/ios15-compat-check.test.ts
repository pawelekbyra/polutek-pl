import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const script = path.join(process.cwd(), 'scripts/ops/ios15-compat-check.mjs');
const dirs: string[] = [];

function scan(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ios15-'));
  dirs.push(dir);
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, name), body);
  const r = spawnSync(process.execPath, [script, dir, '--json'], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) : null };
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('ios15-compat-check', () => {
  it('fails on lookbehind, static blocks and an unguarded color-mix()', () => {
    const { code, out } = scan({
      'a.js': 'var r=/(?<=a)b/;class A{static{A.x=1}}',
      'a.css': '.x{background:color-mix(in srgb,red 50%,blue)}',
    });
    expect(code).toBe(1);
    expect(out.fails.map((f: { rule: string }) => f.rule).sort()).toEqual(['class-static-block', 'css-color-mix', 'regex-lookbehind']);
  });

  it('accepts a static fallback, @supports guards and feature-checked APIs (WARN only)', () => {
    const { code, out } = scan({
      'ok.js': 'var c="canParse"in URL?1:0;var u=URL.canParse("x");var r=/a\\(?<=b/;',
      'ok.css': '.x{background:#123;background:color-mix(in srgb,red,blue)}@supports (color:color-mix(in srgb,red,blue)){.y{color:color-mix(in srgb,red,blue)}}',
    });
    expect(code).toBe(0);
    expect(out.fails).toEqual([]);
    expect(out.warns.length).toBeGreaterThan(0);
  });

  it('flags media range syntax and native nesting', () => {
    const { out } = scan({ 'n.css': '@media (width >= 40rem){.a{color:red}}.b{&:hover{color:red}}' });
    expect(out.fails.map((f: { rule: string }) => f.rule).sort()).toEqual(['css-media-range', 'css-nesting']);
  });
});
