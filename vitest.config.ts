import { defineConfig } from 'vitest/config';
import path from 'path';
import react from '@vitejs/plugin-react-swc';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // Generous limits, because many tests import heavy modules (Better Auth, Prisma, Stripe) inside the
    // test body: on a cold, heavily loaded machine the first import alone took up to 135 s
    // (auth-instance.test.ts), while CI on Linux needs ~1 s. A timeout here only means "slow machine",
    // never a wrong result, and a real hang still fails. Local CI: docs/operations/LOCAL-CI.md.
    testTimeout: 300_000,
    hookTimeout: 300_000,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/integration/**/*.test.ts'],
    // Random test order inside every file, with a new seed on each run (printed at the start of the run), so a test
    // that only passes on the state left by an earlier one fails instead of hiding. To replay a failing order:
    // npx vitest run <file> --sequence.seed=<printed seed>. A scenario that really is a sequence of steps opts out
    // with describe(name, { shuffle: false }, ...). Note: vi.clearAllMocks() keeps mockReturnValue/mockResolvedValue
    // set by a test; reset them (vi.resetAllMocks() or mockReset()) in beforeEach. Global mockReset: true breaks ~40
    // files that set defaults once at module level, so it is not enabled.
    sequence: { shuffle: true },
    alias: {
      '@admin': path.resolve(__dirname, './apps/admin'),
      '@': path.resolve(__dirname, './'),
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'app/api/**',
        'lib/modules/**',
        'lib/services/**',
        'lib/api/**',
        'lib/webhooks/**',
        'apps/admin/lib/**',
        'apps/admin/proxy.ts',
      ],
    },
  },
});
