// Withdrawal from a Premium purchase within 14 days (Terms of Service § 11; docs/architecture/patron-zone.md,
// "Odstąpienie od umowy"). The buyer pays only for the full days the access was already running; the rest goes back
// to the same payment method and that payment's period leaves the access.
import type { AppContext } from "@/lib/modules/shared/app-context";
import { PaymentStatus } from "@prisma/client";
import { logger } from "@/lib/logger";
import { recordAlert } from "@/lib/observability";
import { paymentKeySet } from "@/lib/payments/stripe-key-sets";
import { recordAuditEvent } from "@/lib/modules/audit";
import { patronProduct, readPaymentConsents, readPaymentProductId, revokePatronAccessForPayment, subtractPlanDuration } from "@/lib/modules/patron-zone";
import { readPass } from "@/lib/modules/patron-zone/infrastructure/pass-store";
import { PaymentRepository } from "../infrastructure/payment.repository";
import { getStripeClient } from "../infrastructure/stripe-client";
import { isPremiumPassPayment } from "../domain/payment.purpose";
import { syncRefundsFromStripe } from "./sync-refunds.use-case";

export const WITHDRAWAL_DAYS = 14;
const DAY_MS = 86_400_000;
const warsawDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" });

/** Last day (YYYY-MM-DD, Warsaw) on which the buyer may still withdraw: 14 days after the purchase day, a weekend moves it to Monday. */
export function withdrawalLastDay(concludedAt: Date): string {
  const day = new Date(`${warsawDay.format(concludedAt)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + WITHDRAWAL_DAYS);
  if (day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 2);
  else if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** The price of the full days already used; unfinished days are not charged. */
export function usedPart(input: { amountMinor: number; periodStart: Date; periodEnd: Date; now: Date }): { usedDays: number; feeMinor: number } {
  const totalDays = Math.max(1, Math.round((input.periodEnd.getTime() - input.periodStart.getTime()) / DAY_MS));
  const usedDays = Math.min(totalDays, Math.max(0, Math.floor((input.now.getTime() - input.periodStart.getTime()) / DAY_MS)));
  return { usedDays, feeMinor: Math.round((input.amountMinor * usedDays) / totalDays) };
}

export type WithdrawalQuote = {
  paymentId: string;
  currency: string;
  paidMinor: number;
  usedDays: number;
  feeMinor: number;
  refundMinor: number;
  lastDay: string;
};

/** What the buyer's newest Premium payment can still be withdrawn from; null when there is nothing to withdraw. */
export async function quoteWithdrawal(ctx: AppContext, userId: string): Promise<WithdrawalQuote | null> {
  const record = await readPass(ctx.prisma, userId);
  if (!record || record.provider !== "STRIPE" || !record.expiresAt) return null;
  const paymentId = record.paymentIds.at(-1);
  if (!paymentId) return null;
  const payment = await new PaymentRepository().findById(paymentId, ctx.db.read);
  if (!payment || payment.userId !== userId || !isPremiumPassPayment(payment.metadata)) return null;
  if (payment.status !== PaymentStatus.SUCCEEDED && payment.status !== PaymentStatus.PARTIALLY_REFUNDED) return null;
  const product = patronProduct(readPaymentProductId(payment.metadata));
  const lastDay = withdrawalLastDay(payment.createdAt);
  const now = ctx.now();
  if (!product || warsawDay.format(now) > lastDay) return null;

  const periodEnd = new Date(record.expiresAt);
  // Without the request for immediate access the withdrawal is free of charge (§ 11).
  const { usedDays, feeMinor } = readPaymentConsents(payment.metadata)
    ? usedPart({ amountMinor: payment.amountMinor, periodStart: subtractPlanDuration(periodEnd, product.duration), periodEnd, now })
    : { usedDays: 0, feeMinor: 0 };
  return {
    paymentId,
    currency: payment.currency.toUpperCase(),
    paidMinor: payment.amountMinor,
    usedDays,
    feeMinor,
    refundMinor: Math.max(0, payment.amountMinor - feeMinor - (payment.refundedAmountMinor ?? 0)),
    lastDay,
  };
}

export type WithdrawalResult =
  | { ok: true; quote: WithdrawalQuote; at: Date }
  | { ok: false; code: "NOTHING_TO_WITHDRAW" }
  | { ok: false; code: "QUOTE_CHANGED"; quote: WithdrawalQuote }
  | { ok: false; code: "REFUND_FAILED" };

/**
 * Carries the withdrawal out. `expectedRefundMinor` is the sum the buyer saw and confirmed: if it changed meanwhile
 * (a new day started) nothing happens and the new sum is shown first.
 */
export async function withdrawPremium(ctx: AppContext, userId: string, expectedRefundMinor: number): Promise<WithdrawalResult> {
  const quote = await quoteWithdrawal(ctx, userId);
  if (!quote) return { ok: false, code: "NOTHING_TO_WITHDRAW" };
  if (quote.refundMinor !== expectedRefundMinor) return { ok: false, code: "QUOTE_CHANGED", quote };

  const payment = await new PaymentRepository().findById(quote.paymentId, ctx.db.read);
  if (!payment) return { ok: false, code: "NOTHING_TO_WITHDRAW" };
  const at = ctx.now();
  const productId = readPaymentProductId(payment.metadata);

  // The declaration is recorded before any money moves: it stands even if the refund has to be finished by hand.
  await recordAuditEvent(ctx, {
    action: "PREMIUM_WITHDRAWAL_REQUESTED",
    targetType: "Payment",
    targetId: payment.id,
    metadata: { userId, currency: quote.currency, paidMinor: quote.paidMinor, usedDays: quote.usedDays, feeMinor: quote.feeMinor, refundMinor: quote.refundMinor },
  });

  if (quote.refundMinor > 0) {
    try {
      if (!payment.stripeIntentId) throw new Error("payment without a Stripe intent");
      await getStripeClient(paymentKeySet(payment.metadata)).refunds.create(
        { payment_intent: payment.stripeIntentId, amount: quote.refundMinor, reason: "requested_by_customer", metadata: { withdrawal: "1" } },
        { idempotencyKey: `withdrawal-${payment.id}-${payment.refundedAmountMinor ?? 0}-${quote.refundMinor}` },
      );
    } catch (error) {
      logger.error(`[Withdrawal] Stripe refund failed for payment ${payment.id}:`, error);
      recordAlert("payment.withdrawal_refund_failed", { paymentId: payment.id });
      return { ok: false, code: "REFUND_FAILED" };
    }
    const sync = await syncRefundsFromStripe({ paymentId: payment.id }, ctx);
    if (!sync.ok) recordAlert("payment.refund_sync_failed", { paymentId: payment.id });
  }

  // A full refund already took the access back in the sync; this covers the partial one (idempotent).
  await ctx.db.writeTransaction((tx) => revokePatronAccessForPayment(tx, { userId, paymentId: payment.id, productId, amountMinor: payment.amountMinor, now: at }));
  return { ok: true, quote, at };
}
