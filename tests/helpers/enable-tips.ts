// Tips are off by default (lib/payments/tips-availability.ts). Tests of the tip flow itself switch them on with a
// complete TEST seller; vi.unstubAllEnvs() (or the next stub) restores the default.
import { vi } from 'vitest';

export function enableTips() {
  vi.stubEnv('TIPS_ENABLED', 'on');
  vi.stubEnv('PLATFORM_GATE_SALES', 'on');
  vi.stubEnv('NEXT_PUBLIC_SELLER_NIP', '1234563218');
  vi.stubEnv('NEXT_PUBLIC_SELLER_KRS', '0000123456');
}
