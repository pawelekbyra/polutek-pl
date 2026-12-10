/**
 * K05: POST /api/checkout/create-intent refuses an account without an ACTIVE Premium pass, on a real Postgres
 * (the pass is a real AppSetting row read by the real viewerPassState). Stripe is never reached: the payments module is mocked.
 *
 *   DATABASE_URL=postgresql://... npx vitest run --config vitest.postgres.config.ts tests/postgres/tip-premium-gate.pg.test.ts
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkoutDemoPass } from '@/lib/modules/patron-zone';
import { createAppContext } from '@/lib/modules/shared/app-context';

const mocks = vi.hoisted(() => ({ userId: '' as string }));

vi.mock('@/lib/auth/server', () => ({ auth: vi.fn(async () => ({ userId: mocks.userId })) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@/lib/modules/users', () => ({ getOrCreateCurrentUser: vi.fn().mockResolvedValue({}), recordTermsAcceptance: vi.fn() }));
vi.mock('@/lib/payments/currency-settings', () => ({ validatePaymentAmountMinorAsync: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/modules/payments', () => ({
  createCheckoutIntent: vi.fn().mockResolvedValue({ ok: true, data: { paymentId: 'pay_pg', clientSecret: 'secret_pg', paymentMethodTypes: [], status: 'PENDING', terminal: false } }),
}));

import { POST } from '@/app/api/checkout/create-intent/route';
import { createCheckoutIntent } from '@/lib/modules/payments';
import { enableTips } from '../helpers/enable-tips';

const prisma = new PrismaClient();
const stamp = Date.now().toString(36);
const noPass = `pg-tip-none-${stamp}`;
const expired = `pg-tip-expired-${stamp}`;
const active = `pg-tip-active-${stamp}`;

const tip = () => new NextRequest('http://localhost/api/checkout/create-intent', {
  method: 'POST',
  body: JSON.stringify({ amountMinor: 1000, currency: 'PLN' }),
});

async function grantDemoPass(userId: string) {
  const result = await checkoutDemoPass(createAppContext({ actor: { type: 'user', userId }, prisma }), {
    requestId: randomUUID(),
    productId: 'ACCESS_30D',
    currency: 'PLN',
    method: 'blik',
    consents: { terms: true, waiver: true },
    simulate: 'success',
  });
  expect(result.ok).toBe(true);
}

beforeEach(() => {
  process.env.PREMIUM_PASS_EXPERIMENT = 'all';
  delete process.env.PREMIUM_PASS_PAYMENTS;
  vi.mocked(createCheckoutIntent).mockClear();
  enableTips();
});

afterAll(async () => {
  delete process.env.PREMIUM_PASS_EXPERIMENT;
  await prisma.appSetting.deleteMany({ where: { key: { startsWith: 'xp.premium_pass:pg-tip-' } } });
  await prisma.$disconnect();
});

describe('tip route gate against the real schema', () => {
  it('403 for an account that never had a pass', async () => {
    mocks.userId = noPass;
    const res = await POST(tip());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('PREMIUM_REQUIRED');
    expect(createCheckoutIntent).not.toHaveBeenCalled();
  });

  it('403 for an account whose pass has expired', async () => {
    await grantDemoPass(expired);
    const key = `xp.premium_pass:${expired}`;
    const row = await prisma.appSetting.findUniqueOrThrow({ where: { key } });
    const record = JSON.parse(row.value);
    record.expiresAt = new Date(Date.now() - 60_000).toISOString();
    await prisma.appSetting.update({ where: { key }, data: { value: JSON.stringify(record) } });

    mocks.userId = expired;
    const res = await POST(tip());
    expect(res.status).toBe(403);
    expect(createCheckoutIntent).not.toHaveBeenCalled();
  });

  it('200 for an account with an active pass (the payment flow is untouched)', async () => {
    await grantDemoPass(active);
    mocks.userId = active;
    const res = await POST(tip());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ paymentId: 'pay_pg', clientSecret: 'secret_pg' });
    expect(createCheckoutIntent).toHaveBeenCalledTimes(1);
  });
});
