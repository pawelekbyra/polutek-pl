import type { BroadcastRecipientStatus, Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";
import { AppContext } from "../../shared/app-context";
import { UseCaseResult, ok, fail } from "../../shared/result";
import { EmailError, WebhookInvalidPayloadError } from "../domain/email.errors";
import { EmailEventLockService } from "../infrastructure/email-event-lock.service";
import { APP_EMAIL_TAG } from "../infrastructure/resend-email.transport";

/**
 * Amazon SES bounce and complaint events that arrive through SNS (the route verified the SNS signature and topic).
 * Two payload shapes are understood: event publishing (configuration set -> SNS, `eventType`) and identity
 * notifications (`notificationType`). Only Bounce and Complaint are acted on; every other event (Send, Delivery,
 * Open, ...) is acknowledged and ignored.
 * Effects, the same as the Resend webhook: a permanent bounce and a complaint suppress the address (EmailSuppression,
 * source SES_SNS) and move the broadcast recipient to BOUNCED/COMPLAINED; a transient or undetermined bounce is
 * recorded only. Idempotent per SNS MessageId (EmailEvent.providerEventId); a database error is a 5xx so SNS retries.
 */

export type SesEventResult = { received: true; accepted: boolean; ignored?: boolean; duplicate?: boolean };

type Kind = "bounce" | "bounce_transient" | "complaint";

export type NormalizedSesEvent = {
  kind: Kind;
  /** Stored in EmailEvent.type (the same vocabulary as the Resend events). */
  eventType: string;
  sesMessageId: string;
  recipients: string[];
};

const EVENT_TYPE: Record<Kind, string> = {
  bounce: "email.bounced",
  bounce_transient: "email.bounced_transient",
  complaint: "email.complained",
};

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const addresses = (list: unknown): string[] =>
  Array.isArray(list)
    ? list.flatMap((item) => {
        const a = asObject(item)?.emailAddress;
        return typeof a === "string" ? [a] : [];
      })
    : [];

/** null = an event we do not act on (not a bounce/complaint, unknown shape, or mail another sender tagged). */
export function normalizeSesEvent(payload: unknown): NormalizedSesEvent | null {
  const body = asObject(payload);
  const mail = asObject(body?.mail);
  if (!body || !mail || typeof mail.messageId !== "string" || !mail.messageId) return null;

  // Event publishing carries our message tags (X-SES-MESSAGE-TAGS); a different `app` tag is not our mail.
  const appTag = asObject(mail.tags)?.[APP_EMAIL_TAG.name];
  if (appTag !== undefined) {
    const values = Array.isArray(appTag) ? appTag : [appTag];
    if (!values.includes(APP_EMAIL_TAG.value)) return null;
  }

  const name = String(body.eventType ?? body.notificationType ?? "");
  const destination = Array.isArray(mail.destination) ? mail.destination.filter((d): d is string => typeof d === "string") : [];
  const sesMessageId = mail.messageId;

  if (name === "Bounce") {
    const bounce = asObject(body.bounce);
    // Only a Permanent bounce suppresses (as the SES account-level suppression list does); Transient/Undetermined do not.
    const kind: Kind = bounce?.bounceType === "Permanent" ? "bounce" : "bounce_transient";
    const recipients = addresses(bounce?.bouncedRecipients);
    return { kind, eventType: EVENT_TYPE[kind], sesMessageId, recipients: recipients.length ? recipients : destination };
  }
  if (name === "Complaint") {
    const recipients = addresses(asObject(body.complaint)?.complainedRecipients);
    return { kind: "complaint", eventType: EVENT_TYPE.complaint, sesMessageId, recipients: recipients.length ? recipients : destination };
  }
  return null;
}

const STATUS_PRIORITY: Record<string, number> = {
  PENDING: 0, SKIPPED: 1, SENT: 2, DELIVERED: 3, OPENED: 4, CLICKED: 5,
  BOUNCED: 100, COMPLAINED: 100, FAILED: 100, UNSUBSCRIBED: 100,
};

/**
 * Moves a broadcast recipient forward (never backward, never out of a terminal state). The broadcast queue stores
 * the SES message id in `resendEmailId` (provider-neutral column); mail without a recipient row is a no-op.
 */
async function updateRecipientStatus(
  ctx: AppContext,
  sesMessageId: string,
  status: BroadcastRecipientStatus,
  extra: Omit<Prisma.BroadcastEmailRecipientUpdateManyMutationInput, "status"> = {},
) {
  const newPriority = STATUS_PRIORITY[status] ?? 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const recipient = await ctx.prisma.broadcastEmailRecipient.findFirst({ where: { resendEmailId: sesMessageId }, select: { id: true, status: true } });
    if (!recipient) return;
    const current = STATUS_PRIORITY[recipient.status] ?? 0;
    if (newPriority <= current && current !== 0) return;
    const { count } = await ctx.prisma.broadcastEmailRecipient.updateMany({ where: { id: recipient.id, status: recipient.status }, data: { status, ...extra } });
    if (count > 0) return;
  }
  throw new EmailError("Failed to update recipient status after 3 attempts (concurrency)", 503, "CONCURRENCY_ERROR");
}

async function suppress(ctx: AppContext, reason: "BOUNCE" | "COMPLAINT", emails: string[], sesMessageId: string) {
  const unique = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (const email of unique) {
    await ctx.prisma.emailSuppression.upsert({
      where: { email },
      create: { email, reason, active: true, providerEmailId: sesMessageId, source: "SES_SNS" },
      update: { reason, active: true, providerEmailId: sesMessageId },
    });
  }
  logger.info(`[ses-events] Suppression recorded (reason: ${reason}, addresses: ${unique.length})`);
}

export async function handleSesEvent(
  ctx: AppContext,
  input: { snsMessageId: string; payload: unknown },
): Promise<UseCaseResult<SesEventResult, EmailError>> {
  if (!input.snsMessageId) return fail(new WebhookInvalidPayloadError("snsMessageId is required for idempotency"));

  const event = normalizeSesEvent(input.payload);
  if (!event) {
    logger.info("[ses-events] Ignored event (not a bounce/complaint, or not sent by this app)");
    return ok({ received: true, accepted: true, ignored: true });
  }
  if (event.kind !== "bounce_transient" && event.recipients.length === 0) {
    return fail(new WebhookInvalidPayloadError("Bounce/complaint without a recipient address"));
  }

  const lock = new EmailEventLockService({ read: ctx.db.read, write: ctx.prisma });
  // Privacy: identifiers only, never addresses or content.
  const lockStatus = await lock.acquireLock({
    providerEventId: input.snsMessageId,
    type: event.eventType,
    payload: { type: event.eventType, sesMessageId: event.sesMessageId },
  });
  if (lockStatus === "ALREADY_PROCESSED") return ok({ received: true, accepted: true, duplicate: true });
  if (lockStatus === "CONFLICT") return fail(new EmailError("Event lock conflict, retry later", 503, "LOCK_CONFLICT"));

  try {
    const now = new Date();
    if (event.kind === "bounce") {
      await updateRecipientStatus(ctx, event.sesMessageId, "BOUNCED", { bouncedAt: now });
      await suppress(ctx, "BOUNCE", event.recipients, event.sesMessageId);
    } else if (event.kind === "complaint") {
      await updateRecipientStatus(ctx, event.sesMessageId, "COMPLAINED", { complainedAt: now });
      await suppress(ctx, "COMPLAINT", event.recipients, event.sesMessageId);
    }
    // bounce_transient: recorded in EmailEvent only; the address stays deliverable.
    try {
      await lock.releaseWithSuccess(input.snsMessageId, { resendEmailId: event.sesMessageId });
    } catch (releaseError) {
      logger.error(`[ses-events] Could not release lock with success for ${input.snsMessageId}`, releaseError);
      return fail(new EmailError("Failed to finalize event processing (lock release failure)", 503));
    }
    return ok({ received: true, accepted: true, duplicate: false });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("[ses-events] Error processing event", error);
    try {
      await lock.releaseWithFailure(input.snsMessageId, message);
    } catch (releaseError) {
      logger.error(`[ses-events] Could not release lock with failure for ${input.snsMessageId}`, { originalError: message, releaseError });
    }
    return fail(error instanceof EmailError ? error : new EmailError(message || "Internal error during event handling", 500));
  }
}
