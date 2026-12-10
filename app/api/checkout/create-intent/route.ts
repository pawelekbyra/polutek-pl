import { readRequestJsonWithLimit, DEFAULT_JSON_BODY_MAX_BYTES } from "@/lib/utils/request-body";
import { auth } from "@/lib/auth/server";
import { authUnavailableResponse } from "@/lib/auth/availability";
import { NextRequest, NextResponse } from 'next/server';
import { createScopedLogger } from '@/lib/logger';
import { createCheckoutIntent } from '@/lib/modules/payments';
import { viewerPassState } from '@/lib/modules/patron-zone';
import { getOrCreateCurrentUser, recordTermsAcceptance } from '@/lib/modules/users';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { rateLimit } from '@/lib/rate-limit';
import { checkoutSchema } from '@/lib/payments/checkout.schema';
import { validatePaymentAmountMinorAsync } from '@/lib/payments/currency-settings';
import { resolveTips } from '@/lib/payments/tips-availability';
import { handleApiError } from '@/lib/errors';
import { Actor } from '@/lib/modules/shared/actor';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id');
  const scopedLogger = createScopedLogger(requestId);
  try {
    // Money (DP06): read the session row itself; when that lookup is down, refuse instead of guessing.
    const session = await auth({ fresh: true });
    if (session.unavailable) return authUnavailableResponse();
    const { userId } = session;

    if (!userId) {
      return NextResponse.json({
        error: "Unauthorized",
        message: "Twoja sesja wygasła. Zaloguj się ponownie, aby dokonać wpłaty."
      }, { status: 401 });
    }

    // Tips are off unless switched on AND live sales are possible (tips-availability.ts). Refused before anything is
    // read or written: no rate-limit slot, no Terms record, no Payment row, no Stripe call.
    const tips = resolveTips();
    if (!tips.enabled) {
      return NextResponse.json({
        error: "TIPS_DISABLED",
        message: "Napiwki są chwilowo wyłączone. Nic nie zostało pobrane."
      }, { status: 403 });
    }

    // Rate Limiting: 10 intents per 10 mins
    const rateLimitResult = await rateLimit({
        key: `checkout:${userId}`,
        limit: 10,
        windowMs: 10 * 60 * 1000
    });

    if (!rateLimitResult.success) {
        return NextResponse.json({
            error: "Too many requests",
            message: "Zbyt wiele prób płatności. Spróbuj ponownie za 10 minut."
        }, { status: 429 });
    }

    // Throws (-> 404/403 via handleApiError) for a missing or soft-deleted account.
    await getOrCreateCurrentUser(createAppContext(), userId);

    const actor: Actor = {
      type: 'user',
      userId,
    };
    const ctx = createAppContext(actor);

    // Server-side twin of the UI rule (Hero / ChannelHome): a tip is only for an account with an ACTIVE Premium pass.
    // Without this check anyone signed in could start a real payment by calling the route directly (K05).
    const passState = await viewerPassState(ctx, ctx.now());
    if (passState.state !== 'active') {
      return NextResponse.json({
        error: "PREMIUM_REQUIRED",
        message: "Napiwek jest dostępny tylko dla kont z aktywnym Premium."
      }, { status: 403 });
    }

    const body = await readRequestJsonWithLimit(req, DEFAULT_JSON_BODY_MAX_BYTES);
    const result = checkoutSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        error: "INVALID_INPUT",
        message: "Nieprawidłowe dane.",
        details: result.error.flatten()
      }, { status: 400 });
    }

    const { amountMinor, currency, requestId: inputRequestId, acceptedTermsVersion } = result.data;

    const amountError = await validatePaymentAmountMinorAsync(amountMinor, currency);

    if (amountError) {
      return NextResponse.json({ error: amountError }, { status: 400 });
    }

    // The tip gate's Terms checkbox: record which version was accepted (best effort, never blocks a tip).
    if (acceptedTermsVersion) {
      await recordTermsAcceptance(ctx, userId, acceptedTermsVersion).catch((error) => {
        scopedLogger.warn('[create-intent] could not record Terms acceptance', error instanceof Error ? error.message : String(error));
      });
    }

    const checkoutResult = await createCheckoutIntent({
      userId,
      amountMinor,
      currency,
      requestId: inputRequestId,
    }, ctx);

    if (!checkoutResult.ok) {
      return handleApiError(checkoutResult.error);
    }

    return NextResponse.json({
        clientSecret: checkoutResult.data.clientSecret,
        paymentId: checkoutResult.data.paymentId,
        paymentMethodTypes: checkoutResult.data.paymentMethodTypes,
        status: checkoutResult.data.status,
        terminal: checkoutResult.data.terminal,
    });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
