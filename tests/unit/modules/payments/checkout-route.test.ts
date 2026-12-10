import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/checkout/create-intent/route';
import { createCheckoutIntent } from '@/lib/modules/payments';
import { getOrCreateCurrentUser, recordTermsAcceptance } from '@/lib/modules/users';
import { viewerPassState } from '@/lib/modules/patron-zone';
import { LEGAL_DOCUMENTS_VERSION } from '@/lib/legal/version';
import { auth } from '@/lib/auth/server';
import { ok } from '@/lib/modules/shared/result';
import { PaymentStatus } from '@prisma/client';
import { rateLimit } from '@/lib/rate-limit';
import { enableTips } from '../../../helpers/enable-tips';

vi.mock('@/lib/auth/server', () => ({
  auth: vi.fn(),
}));

vi.mock('@/lib/modules/payments', () => ({
  createCheckoutIntent: vi.fn(),
}));

vi.mock('@/lib/modules/users', () => ({
  getOrCreateCurrentUser: vi.fn(),
  recordTermsAcceptance: vi.fn(),
}));

vi.mock('@/lib/modules/patron-zone', () => ({
  viewerPassState: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/payments/currency-settings', () => ({
  validatePaymentAmountMinorAsync: vi.fn().mockResolvedValue(null),
}));

describe('Checkout API Route Response Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    enableTips();
    vi.mocked(viewerPassState).mockResolvedValue({ state: 'active', record: {} } as any);
    vi.mocked(recordTermsAcceptance).mockResolvedValue(undefined as any);
  });

  it('returns status and terminal in JSON response', async () => {
    vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
    vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
    vi.mocked(createCheckoutIntent).mockResolvedValue(ok({
      paymentId: 'pay_123',
      clientSecret: 'secret_123',
      status: PaymentStatus.PENDING,
      terminal: false,
    }));

    const req = new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({ amountMinor: 1000, currency: 'PLN', title: 'Test Payment' }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual(expect.objectContaining({
      paymentId: 'pay_123',
      clientSecret: 'secret_123',
      status: PaymentStatus.PENDING,
      terminal: false,
    }));
  });

  it('returns status and terminal when payment is already terminal', async () => {
    vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
    vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
    vi.mocked(createCheckoutIntent).mockResolvedValue(ok({
      paymentId: 'pay_already_succeeded',
      clientSecret: null,
      status: PaymentStatus.SUCCEEDED,
      terminal: true,
    }));

    const req = new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({
        amountMinor: 1000,
        currency: 'PLN',
        title: 'Test Payment',
        requestId: '550e8400-e29b-41d4-a716-446655440000'
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      paymentId: 'pay_already_succeeded',
      clientSecret: null,
      status: PaymentStatus.SUCCEEDED,
      terminal: true,
    });
  });

  it('records the Terms version the payer ticked, and never lets that block the tip', async () => {
    vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
    vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
    vi.mocked(createCheckoutIntent).mockResolvedValue(ok({ paymentId: 'p', clientSecret: 's', status: PaymentStatus.PENDING, terminal: false }));
    vi.mocked(recordTermsAcceptance).mockRejectedValueOnce(new Error('db down'));

    const res = await POST(new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({ amountMinor: 1000, currency: 'PLN', acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION }),
    }));

    expect(res.status).toBe(200);
    expect(recordTermsAcceptance).toHaveBeenCalledWith(expect.anything(), 'user_123', LEGAL_DOCUMENTS_VERSION);
    expect(createCheckoutIntent).toHaveBeenCalled();
  });

  it('records nothing when the client sent no Terms version', async () => {
    vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
    vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
    vi.mocked(createCheckoutIntent).mockResolvedValue(ok({ paymentId: 'p', clientSecret: 's', status: PaymentStatus.PENDING, terminal: false }));

    await POST(new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({ amountMinor: 1000, currency: 'PLN' }),
    }));

    expect(recordTermsAcceptance).not.toHaveBeenCalled();
  });
  describe('Premium gate (K05: the server repeats the UI rule)', () => {
    const tipRequest = () => new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({ amountMinor: 1000, currency: 'PLN', acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION }),
    });

    it.each([
      ['no pass', { state: 'none' }],
      ['an expired pass', { state: 'expired', record: {} }],
    ])('answers 403 PREMIUM_REQUIRED for %s and starts no payment', async (_label, state) => {
      vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
      vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
      vi.mocked(viewerPassState).mockResolvedValue(state as any);

      const res = await POST(tipRequest());
      const body = await res.json();

      expect(res.status).toBe(403);
      expect(body.error).toBe('PREMIUM_REQUIRED');
      expect(body.message).toEqual(expect.any(String));
      expect(createCheckoutIntent).not.toHaveBeenCalled();
      expect(recordTermsAcceptance).not.toHaveBeenCalled();
    });

    it('checks the pass of the signed-in account', async () => {
      vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);
      vi.mocked(getOrCreateCurrentUser).mockResolvedValue({ id: 'user_123' } as any);
      vi.mocked(createCheckoutIntent).mockResolvedValue(ok({ paymentId: 'p', clientSecret: 's', status: PaymentStatus.PENDING, terminal: false }));

      const res = await POST(tipRequest());

      expect(res.status).toBe(200);
      expect(viewerPassState).toHaveBeenCalledWith(
        expect.objectContaining({ actor: { type: 'user', userId: 'user_123' } }),
        expect.any(Date),
      );
    });

    it('still answers 401 to a guest before looking at any pass', async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const res = await POST(tipRequest());

      expect(res.status).toBe(401);
      expect(viewerPassState).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['the switch is not set', { TIPS_ENABLED: '' }],
    ['the switch has another value', { TIPS_ENABLED: 'true' }],
    ['the sales gate is closed', { PLATFORM_GATE_SALES: 'off' }],
    ['the seller numbers are the placeholder zeros', { NEXT_PUBLIC_SELLER_NIP: '0000000000', NEXT_PUBLIC_SELLER_KRS: '0000000000' }],
    ['the KRS number is missing', { NEXT_PUBLIC_SELLER_KRS: '' }],
  ])('answers 403 TIPS_DISABLED and starts nothing when %s', async (_name, env) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    vi.mocked(auth).mockResolvedValue({ userId: 'user_123' } as any);

    const res = await POST(new NextRequest('http://localhost/api/checkout/create-intent', {
      method: 'POST',
      body: JSON.stringify({ amountMinor: 1000, currency: 'PLN', acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION }),
    }));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('TIPS_DISABLED');
    expect(rateLimit).not.toHaveBeenCalled();
    expect(recordTermsAcceptance).not.toHaveBeenCalled();
    expect(createCheckoutIntent).not.toHaveBeenCalled();
  });
});
