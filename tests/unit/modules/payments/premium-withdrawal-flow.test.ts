import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  sync: vi.fn(),
  revoke: vi.fn(),
  audit: vi.fn(),
  readPass: vi.fn(),
  findById: vi.fn(),
}));

vi.mock("@/lib/modules/patron-zone", async () => {
  const actual = await vi.importActual<typeof import("@/lib/modules/patron-zone/domain/pass-state")>("@/lib/modules/patron-zone/domain/pass-state");
  const config = await vi.importActual<typeof import("@/lib/modules/patron-zone/domain/config")>("@/lib/modules/patron-zone/domain/config");
  return {
    patronProduct: config.patronProduct,
    subtractPlanDuration: actual.subtractPlanDuration,
    readPaymentConsents: () => ({ termsVersion: "v", waiverAt: "2027-01-04T10:00:00Z" }),
    readPaymentProductId: () => "ACCESS_30D",
    revokePatronAccessForPayment: mocks.revoke,
  };
});
vi.mock("@/lib/modules/patron-zone/infrastructure/pass-store", () => ({ readPass: mocks.readPass }));
vi.mock("@/lib/modules/payments/infrastructure/payment.repository", () => ({ PaymentRepository: class { findById = mocks.findById; } }));
vi.mock("@/lib/modules/payments/infrastructure/stripe-client", () => ({ getStripeClient: () => ({ refunds: { create: mocks.create } }) }));
vi.mock("@/lib/modules/payments/application/sync-refunds.use-case", () => ({ syncRefundsFromStripe: mocks.sync }));
vi.mock("@/lib/modules/audit", () => ({ recordAuditEvent: mocks.audit }));

import { withdrawPremium } from "@/lib/modules/payments/application/withdraw-premium.use-case";

const ctx = {
  prisma: {},
  db: { read: {}, writeTransaction: (fn: (tx: unknown) => unknown) => fn({}) },
  now: () => new Date("2027-01-10T10:00:00Z"),
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readPass.mockResolvedValue({ provider: "STRIPE", expiresAt: "2027-02-03T10:00:00Z", paymentIds: ["p1"] });
  mocks.findById.mockResolvedValue({ id: "p1", userId: "u1", amountMinor: 1499, currency: "PLN", status: "SUCCEEDED", stripeIntentId: "pi_1", refundedAmountMinor: 0, createdAt: new Date("2027-01-04T10:00:00Z"), metadata: { purpose: "premium_pass" } });
  mocks.sync.mockResolvedValue({ ok: true });
});

vi.mock("@/lib/modules/payments/domain/payment.purpose", () => ({ isPremiumPassPayment: () => true }));

describe("withdrawPremium", () => {
  it("refunds the unused part once and takes the access back", async () => {
    const result = await withdrawPremium(ctx, "u1", 1199);
    expect(result.ok).toBe(true);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_1", amount: 1199 }), { idempotencyKey: "withdrawal-p1-0-1199" });
    expect(mocks.revoke).toHaveBeenCalledOnce();
  });

  it("does nothing when the sum the buyer saw is no longer right", async () => {
    const result = await withdrawPremium(ctx, "u1", 1499);
    expect(result).toMatchObject({ ok: false, code: "QUOTE_CHANGED" });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("keeps the access when Stripe refuses the refund, with the declaration on record", async () => {
    mocks.create.mockRejectedValueOnce(new Error("stripe down"));
    expect(await withdrawPremium(ctx, "u1", 1199)).toEqual({ ok: false, code: "REFUND_FAILED" });
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("is not offered for another person's payment or after the 14 days", async () => {
    expect(await withdrawPremium(ctx, "someone-else", 1199)).toEqual({ ok: false, code: "NOTHING_TO_WITHDRAW" });
    const late = { ...(ctx as Record<string, unknown>), now: () => new Date("2027-02-01T10:00:00Z") } as never;
    expect(await withdrawPremium(late, "u1", 1199)).toEqual({ ok: false, code: "NOTHING_TO_WITHDRAW" });
  });
});
