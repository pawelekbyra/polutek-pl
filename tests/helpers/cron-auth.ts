import { afterEach, beforeEach, describe, expect, it, type Mock } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Shared test helper for `app/api/cron/** /route.ts` handlers: they all start with the same
 * `Authorization: Bearer ${CRON_SECRET}` check (fail closed when the secret is not configured).
 *
 * `describeCronAuth` registers the auth cases once per route; the route's own test file adds the happy and
 * error paths. CRON_SECRET is set before and restored after every test, so tests do not depend on order.
 */

export const TEST_CRON_SECRET = 'test_cron_secret_0123456789';

type CronHandler = (req: NextRequest) => Promise<Response>;

export function cronRequest(path: string, authorization?: string | null, query = ''): NextRequest {
  return new NextRequest(`http://localhost${path}${query}`, {
    headers: authorization ? { Authorization: authorization } : {},
  });
}

/** Sets CRON_SECRET for every test in the surrounding describe and puts the previous value back afterwards. */
export function setupCronSecret(secret: string = TEST_CRON_SECRET): void {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = secret;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  });
}

export function describeCronAuth(options: {
  path: string;
  handler: CronHandler;
  /** The work the route does after authorization; none of them may run for a rejected call. */
  sideEffects: () => Mock[];
}): void {
  const { path, handler, sideEffects } = options;
  setupCronSecret();

  const expectRejected = async (res: Response) => {
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    for (const effect of sideEffects()) expect(effect).not.toHaveBeenCalled();
  };

  describe('authorization (CRON_SECRET)', () => {
    it('rejects a call without an Authorization header', async () => {
      await expectRejected(await handler(cronRequest(path)));
    });

    it('rejects a wrong token of a different length', async () => {
      await expectRejected(await handler(cronRequest(path, 'Bearer nope')));
    });

    it('rejects a wrong token of the same length', async () => {
      const wrong = `Bearer ${'x'.repeat(TEST_CRON_SECRET.length)}`;
      await expectRejected(await handler(cronRequest(path, wrong)));
    });

    it('rejects the bare secret without the Bearer scheme', async () => {
      await expectRejected(await handler(cronRequest(path, TEST_CRON_SECRET)));
    });

    it('fails closed when CRON_SECRET is not configured, even for a header that "matches" the empty secret', async () => {
      delete process.env.CRON_SECRET;
      await expectRejected(await handler(cronRequest(path, 'Bearer ')));
      await expectRejected(await handler(cronRequest(path, 'Bearer')));
    });
  });
}

export const bearer = (secret: string = TEST_CRON_SECRET) => `Bearer ${secret}`;
