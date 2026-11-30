import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// K06-P1: image builds must type-check. Bypassing it (ignoreBuildErrors=true) let type errors reach production
// unnoticed (audit R09). This guards both Next configs; the real proof is a deliberate TS2322 failing .

const root = path.resolve(__dirname, '../../..');

async function loadConfig(relative: string) {
  const mod = await import(pathToFileURL(path.join(root, relative)).href);
  return (mod.default ?? mod) as { typescript?: { ignoreBuildErrors?: boolean } };
}

describe('next build type validation', () => {
  it.each(['next.config.mjs', 'apps/admin/next.config.mjs'])('%s does not ignore build type errors', async (file) => {
    const config = await loadConfig(file);
    expect(config.typescript).toBeDefined();
    expect(config.typescript?.ignoreBuildErrors).toBe(false);
  });
});
