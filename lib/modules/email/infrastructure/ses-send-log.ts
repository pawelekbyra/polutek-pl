import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

/** EmailEvent.type of a mail SES accepted (Resend sends come from its webhook as `email.sent`). */
export const SES_SENT_EVENT = "email.sent_ses";

/** Counter for the admin panel: no address, no content. Best effort, a failure never affects the send. */
export async function recordSesSend(kind: string, sesMessageId: string | null): Promise<void> {
  try {
    await prisma.emailEvent.create({
      data: { type: SES_SENT_EVENT, resendEmailId: sesMessageId, payload: { kind }, processedAt: new Date() },
    });
  } catch (error) {
    logger.warn("[email] could not record a SES send", { error: error instanceof Error ? error.message : String(error) });
  }
}
