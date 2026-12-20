import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/feature-flags', () => ({ flags: {} }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { getEmailFrom } from '@/lib/modules/email/infrastructure/resend-email.transport';

describe('email sender display name', () => {
  // Test files share a worker process, so process.env can still hold an EMAIL_FROM set by another file. Every test
  // states its own value and the original is put back afterwards.
  beforeEach(() => {
    vi.stubEnv('EMAIL_FROM', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('adds the brand name to a bare EMAIL_FROM address', () => {
    vi.stubEnv('EMAIL_FROM', 'no-reply@pawelperfect.com');
    expect(getEmailFrom()).toBe('Pawel Perfect <no-reply@pawelperfect.com>');
  });

  it('keeps an EMAIL_FROM that already has a display name', () => {
    vi.stubEnv('EMAIL_FROM', 'Someone <x@pawelperfect.pl>');
    expect(getEmailFrom()).toBe('Someone <x@pawelperfect.pl>');
  });

  it('falls back to the brand sender when EMAIL_FROM is unset', () => {
    expect(getEmailFrom()).toBe('Pawel Perfect <no-reply@pawelperfect.com>');
  });
});
