import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const compose = readFileSync(join(process.cwd(), 'deploy/serwerek/docker-compose.yml'), 'utf8').replace(/\r\n/g, '\n');

/** Text of one top-level service block ("  <name>:" up to the next service or the end). */
function serviceBlock(name: string): string {
  const start = compose.indexOf(`\n  ${name}:\n`);
  expect(start, name).toBeGreaterThan(-1);
  const rest = compose.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

describe('production compose logging', () => {
  it('app, encoder, admin and collector log to the host journal with their own tag (logs survive a deploy)', () => {
    for (const svc of ['app', 'encoder', 'admin', 'collector']) {
      const block = serviceBlock(svc);
      expect(block, svc).toMatch(/logging:\n\s+driver: journald\n\s+options: \{ tag: polutek-[a-z]+ \}/);
      expect(block, svc).toContain(`tag: polutek-${svc} `);
      expect(block, svc).not.toContain('json-file');
    }
  });

  it('db is not touched by the logging change (changing it would recreate the database container)', () => {
    expect(serviceBlock('db')).not.toContain('logging:');
  });
});
