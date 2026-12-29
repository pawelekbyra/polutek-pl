// patron zone (docs/architecture/patron-zone.md, "Odstąpienie od umowy")
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/errors";
import { getActorFromAuth } from "@/lib/api/auth";
import { rateLimit } from "@/lib/rate-limit";
import { readRequestJsonOrNullWithLimit } from "@/lib/utils/request-body";
import { createAppContext } from "@/lib/modules/shared/app-context";
import { passUserId, premiumPassFor } from "@/lib/modules/patron-zone";
import { quoteWithdrawal, withdrawPremium } from "@/lib/modules/payments";
import { sendWithdrawalConfirmationEmail } from "@/lib/modules/email/application/send-withdrawal-confirmation-email";
import { price } from "@/app/components/premium-pass/pass-copy";
import { passErrorResponse, passInvalidRequest, PASS_NO_STORE } from "../responses";

export const dynamic = "force-dynamic";

const inputSchema = z.object({ refundMinor: z.number().int().nonnegative(), language: z.string().max(8) });

async function viewer() {
  const actor = await getActorFromAuth({ money: true });
  const userId = premiumPassFor(actor) ? passUserId(actor) : null;
  return { actor, userId };
}

/** What the viewer's own newest purchase can still be withdrawn from (`quote: null` = nothing). */
export async function GET() {
  try {
    const { actor, userId } = await viewer();
    if (!userId) return passErrorResponse({ code: "NOT_VISIBLE" });
    return NextResponse.json({ quote: await quoteWithdrawal(createAppContext({ actor }), userId) }, { headers: PASS_NO_STORE });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { actor, userId } = await viewer();
    if (!userId) return passErrorResponse({ code: "NOT_VISIBLE" });

    const limit = await rateLimit({ key: `premium-pass:withdrawal:${userId}`, limit: 5, windowMs: 10 * 60_000 });
    if (!limit.success) return NextResponse.json({ code: "RATE_LIMITED" }, { status: 429, headers: PASS_NO_STORE });

    const parsed = inputSchema.safeParse(await readRequestJsonOrNullWithLimit(req));
    if (!parsed.success) return passInvalidRequest();

    const ctx = createAppContext({ actor });
    const result = await withdrawPremium(ctx, userId, parsed.data.refundMinor);
    if (!result.ok) {
      const status = result.code === "REFUND_FAILED" ? 502 : 409;
      return NextResponse.json({ code: result.code, ...("quote" in result ? { quote: result.quote } : {}) }, { status, headers: PASS_NO_STORE });
    }

    const user = await ctx.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user?.email) {
      const language = parsed.data.language === "pl" ? "pl" : "en";
      await sendWithdrawalConfirmationEmail({
        to: user.email,
        language,
        paymentId: result.quote.paymentId,
        receivedAt: result.at,
        refund: result.quote.refundMinor > 0 ? price(language, result.quote.refundMinor, result.quote.currency) : null,
      });
    }
    return NextResponse.json({ quote: result.quote, at: result.at.toISOString() }, { headers: PASS_NO_STORE });
  } catch (error) {
    return handleApiError(error);
  }
}
