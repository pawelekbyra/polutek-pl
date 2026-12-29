import Stripe from "stripe";
import { AppContext } from "@/lib/modules/shared/app-context";
import { UseCaseResult, ok as success, fail as failure } from "@/lib/modules/shared/result";
import { PaymentStatus, Prisma } from "@prisma/client";
import { CreateCheckoutIntentInput, CheckoutResultDto, PaymentDto } from "../domain/payment.dto";
import { PaymentPolicy } from "../domain/payment.policy";
import { isPremiumPassPayment, PAYMENT_PURPOSE_PREMIUM_PASS } from "../domain/payment.purpose";
import { InvalidPaymentRequestError, UserNotFoundError, PaymentProviderError, PaymentError } from "../domain/payment.errors";
import { PaymentRepository } from "../infrastructure/payment.repository";
import { MainChannelService } from "@/lib/modules/channel";
import { getStripeClient } from "../infrastructure/stripe-client";
import { keySetForNewPayment, paymentKeySet, STRIPE_KEY_SET_METADATA_FIELD } from "@/lib/payments/stripe-key-sets";
import { logger } from "@/lib/logger";
import { resolveTips } from "@/lib/payments/tips-availability";
import { APP_NAME } from "@/lib/constants";

/** Intent states whose amount and currency may still change (nothing confirmed yet). */
const UPDATABLE_INTENT_STATES: ReadonlySet<Stripe.PaymentIntent.Status> = new Set([
  "requires_payment_method",
  "requires_confirmation",
]);

/** Shown in the BLIK banking app, on statements and in the Dashboard; never taken from the client. */
export function tipIntentDescription(language: string | null | undefined): string {
  // Polish for a Polish (or unknown) account; every other interface language gets English.
  return !language || language === "pl" ? `Napiwek dla ${APP_NAME}` : `Tip for ${APP_NAME}`;
}

/** Shown in the BLIK app and on statements for a patron-zone payment (patron zone); never from the client. */
export function patronIntentDescription(language: string | null | undefined): string {
  return !language || language === "pl" ? `Dostęp Premium: ${APP_NAME}` : `Premium access: ${APP_NAME}`;
}

class PaymentInProgressError extends PaymentError {
  constructor() {
    super("This tip is already being paid. Finish or cancel it before changing the amount.", "PAYMENT_IN_PROGRESS", 409);
    this.name = "PaymentInProgressError";
  }
}

class TipsDisabledError extends PaymentError {
  constructor() {
    super("Tips are currently switched off.", "TIPS_DISABLED", 403);
    this.name = "TipsDisabledError";
  }
}

type CheckoutError = InvalidPaymentRequestError | UserNotFoundError | PaymentProviderError | PaymentError;

function terminal(payment: PaymentDto): CheckoutResultDto {
  return { paymentId: payment.id, clientSecret: null, status: payment.status, terminal: true };
}

function ready(paymentId: string, intent: Stripe.PaymentIntent): CheckoutResultDto {
  return { paymentId, clientSecret: intent.client_secret, paymentMethodTypes: intent.payment_method_types };
}

/**
 * Creates (or, for the same attempt, reuses and updates) the PaymentIntent for one tip.
 *
 * One attempt = one client `requestId` = one local Payment = one PaymentIntent. Going back and
 * changing the amount or currency updates that intent instead of opening a new one, so abandoned
 * screens don't leave a trail of open intents and PENDING rows. Whatever is left unpaid is canceled
 * by the reconciliation cron after 24 h.
 */
export async function createCheckoutIntent(
  input: CreateCheckoutIntentInput,
  ctx: AppContext
): Promise<UseCaseResult<CheckoutResultDto, CheckoutError>> {
  if (!PaymentPolicy.canCreateCheckout(ctx.actor)) {
    return failure(new InvalidPaymentRequestError("Actor not authorized to create checkout intent."));
  }

  // Everything that is not a patron-zone payment is a tip. Checked here too, so no other caller can start one.
  if (input.purpose !== PAYMENT_PURPOSE_PREMIUM_PASS && !resolveTips().enabled) {
    return failure(new TipsDisabledError());
  }

  const repo = new PaymentRepository();
  // Patron-zone payments use the premium key set when it is configured (test keys for the owner's trial), tips and
  // everything else the default set. The choice is stored on the payment, so every later call for it (reuse,
  // webhook, reconciliation, refunds) talks to the same Stripe mode.
  const keySet = keySetForNewPayment(input.purpose);
  const stripe = getStripeClient(keySet);
  const currency = PaymentPolicy.getDbCurrency(input.currency);

  const user = await repo.findUser(input.userId, ctx.db.read);
  if (!user) return failure(new UserNotFoundError(input.userId));

  try {
    if (input.requestId) {
      const existing = await repo.findPaymentByRequestId(input.userId, input.requestId, ctx.db.read);
      if (existing) return await reuseAttempt(existing, input, user, ctx);
    }

    const mainChannel = await MainChannelService.getRequired(ctx);
    const creatorId = mainChannel.id;

    // A customer belongs to one Stripe account mode: the stored id is a live-mode customer, so a premium-set
    // (test mode) payment is created without a customer and never touches User.stripeCustomerId.
    let stripeCustomerId = keySet === "premium" ? null : user.stripeCustomerId;
    if (keySet === "default" && !stripeCustomerId) {
      const customer = await stripe.customers.create({ email: user.email, metadata: { userId: user.id } });
      stripeCustomerId = customer.id;
      await repo.updateStripeCustomerId(user.id, stripeCustomerId, ctx.prisma);
    }

    let payment: PaymentDto;
    try {
      payment = await repo.createPayment({
        userId: user.id,
        creatorId,
        amountMinor: input.amountMinor,
        currency,
        status: PaymentStatus.PENDING,
        metadata: {
          ...(input.requestId ? { requestId: input.requestId } : {}),
          ...(input.purpose ? { purpose: input.purpose } : {}),
          ...(input.purpose && input.productId ? { productId: input.productId } : {}),
          ...(keySet === "premium" ? { [STRIPE_KEY_SET_METADATA_FIELD]: keySet } : {}),
        },
        requestId: input.requestId ?? null,
      }, ctx.prisma);
    } catch (error) {
      // A concurrent request for the same attempt won the race: continue with its row.
      if (input.requestId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await repo.findPaymentByRequestId(input.userId, input.requestId, ctx.db.read);
        if (existing) return await reuseAttempt(existing, input, user, ctx);
      }
      throw error;
    }

    try {
      const intent = await createIntentFor(payment, { ...user, stripeCustomerId }, ctx);
      return success(ready(payment.id, intent));
    } catch (error) {
      logger.error(`[createCheckoutIntent] Error creating Stripe intent for payment ${payment.id}`, error);
      await repo.updatePayment(payment.id, { status: PaymentStatus.FAILED }, ctx.prisma);
      return failure(new PaymentProviderError("The payment could not be started. Please try again in a moment."));
    }
  } catch (error) {
    if (error instanceof PaymentError) return failure(error);
    // Stripe/DB details stay in the log; the client only gets a generic message (a Stripe error
    // can name the account configuration, e.g. "Invalid API Key provided: sk_live_****").
    logger.error(`[createCheckoutIntent] Checkout failed for user ${input.userId}`, error);
    return failure(new PaymentProviderError("The payment could not be started. Please try again in a moment."));
  }
}

type CheckoutUser = { id: string; language: string | null; stripeCustomerId: string | null };

/**
 * Creates the intent of a local payment row. The idempotency key is the payment id, so a
 * concurrent request for the same row (or a retry after a crash between the two writes) gets the
 * same intent back from Stripe instead of a second one.
 */
async function createIntentFor(payment: PaymentDto, user: CheckoutUser, ctx: AppContext): Promise<Stripe.PaymentIntent> {
  const repo = new PaymentRepository();
  const intent = await getStripeClient(paymentKeySet(payment.metadata)).paymentIntents.create({
    amount: payment.amountMinor,
    currency: PaymentPolicy.getStripeCurrency(payment.currency),
    // The stored customer id is a default-set (live) customer; a premium-set payment is created without one.
    customer: paymentKeySet(payment.metadata) === "premium" ? undefined : user.stripeCustomerId ?? undefined,
    description: isPremiumPassPayment(payment.metadata) ? patronIntentDescription(user.language) : tipIntentDescription(user.language),
    metadata: {
      userId: user.id,
      paymentId: payment.id,
      ...(isPremiumPassPayment(payment.metadata) ? { purpose: PAYMENT_PURPOSE_PREMIUM_PASS } : {}),
      ...(isPremiumPassPayment(payment.metadata) && typeof payment.metadata?.productId === "string" ? { productId: payment.metadata.productId } : {}),
      ...(payment.requestId ? { requestId: payment.requestId } : {}),
      creatorId: payment.creatorId,
    },
    // Stripe decides which methods apply (dashboard settings, currency, amount); the tip gate
    // reads them back from `payment_method_types` to draw its tiles.
    automatic_payment_methods: { enabled: true },
  }, {
    idempotencyKey: `payment-intent-${payment.id}`,
  });
  await repo.updatePayment(payment.id, { stripeIntentId: intent.id }, ctx.prisma);
  return intent;
}

/** Same attempt again (Back → new amount, a retried request, a re-opened gate in the same tab). */
async function reuseAttempt(
  existing: PaymentDto,
  input: CreateCheckoutIntentInput,
  user: CheckoutUser,
  ctx: AppContext,
): Promise<UseCaseResult<CheckoutResultDto, CheckoutError>> {
  const repo = new PaymentRepository();
  // The existing attempt keeps the key set it was created with, whatever the configuration is now.
  const stripe = getStripeClient(paymentKeySet(existing.metadata));
  const currency = PaymentPolicy.getDbCurrency(input.currency);

  // patron zone: a tip attempt and a patron-zone attempt never touch each other's payment. Otherwise the
  // tip route (its own, lower limits) could re-price a patron payment through its request id.
  if (isPremiumPassPayment(existing.metadata) !== (input.purpose === PAYMENT_PURPOSE_PREMIUM_PASS)) {
    return failure(new InvalidPaymentRequestError("This payment attempt belongs to another flow."));
  }

  // The browser loads Stripe.js with the key of the CURRENT set; an unpaid attempt created with the other set could
  // not be paid from there. `terminal` makes the client start a fresh attempt (new requestId) instead of reusing it.
  if (existing.status === PaymentStatus.PENDING && paymentKeySet(existing.metadata) !== keySetForNewPayment(input.purpose)) {
    return success(terminal(existing));
  }

  // Paid, failed to start, canceled: the client starts a fresh attempt with a new requestId.
  if (existing.status !== PaymentStatus.PENDING) {
    return success(terminal(existing));
  }

  // The row exists but its intent isn't recorded yet: another request is creating it right now,
  // or that request crashed. The same idempotency key yields the same intent either way.
  let intent: Stripe.PaymentIntent;
  try {
    intent = existing.stripeIntentId
      ? await stripe.paymentIntents.retrieve(existing.stripeIntentId)
      : await createIntentFor(existing, user, ctx);
  } catch (error) {
    // The keys were replaced (test -> live) and this intent is unknown to the new ones: start a fresh attempt.
    if ((error as { code?: string } | null)?.code === "resource_missing") return success(terminal(existing));
    throw error;
  }

  if (intent.status === "canceled" || intent.status === "succeeded") {
    // succeeded: the webhook/fast path records it; canceled: abandoned. Either way, not reusable.
    if (intent.status === "canceled") await repo.markUnpaidPaymentCanceled(existing.id, ctx.prisma);
    return success(terminal({ ...existing, status: intent.status === "canceled" ? PaymentStatus.CANCELED : PaymentStatus.SUCCEEDED }));
  }

  // patron zone: another product on the same attempt moves the amount AND the product id together.
  const existingMeta = (existing.metadata && typeof existing.metadata === "object" ? existing.metadata : {}) as Record<string, unknown>;
  const productChanged = Boolean(input.purpose && input.productId && existingMeta.productId !== input.productId);
  const changed = existing.amountMinor !== input.amountMinor || existing.currency !== currency || productChanged;
  if (!changed) return success(ready(existing.id, intent));

  if (!UPDATABLE_INTENT_STATES.has(intent.status)) {
    // requires_action (BLIK/3DS waiting in the bank app) or processing: the amount can't move now.
    return failure(new PaymentInProgressError());
  }

  // Stripe first, then the row: if the row update fails the client gets an error and retries,
  // and fulfillPayment's amount check refuses to record a mismatched row in the meantime.
  intent = await stripe.paymentIntents.update(intent.id, {
    amount: input.amountMinor,
    currency: PaymentPolicy.getStripeCurrency(currency),
    ...(productChanged ? { metadata: { productId: input.productId! } } : {}),
  });
  const count = await repo.updatePendingPaymentAmount(existing.id, input.amountMinor, currency, ctx.prisma, productChanged ? { ...existingMeta, productId: input.productId } : undefined);
  if (count === 0) {
    // The row stopped being PENDING in between (paid or canceled): treat as finished.
    const current = await repo.findById(existing.id, ctx.db.read);
    return success(terminal(current ?? existing));
  }
  logger.info(`[createCheckoutIntent] Updated intent of payment ${existing.id} to the new amount.`);
  return success(ready(existing.id, intent));
}
