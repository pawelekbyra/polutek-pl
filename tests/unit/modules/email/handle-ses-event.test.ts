import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/modules/email/infrastructure/email-event-lock.service');

import { handleSesEvent, normalizeSesEvent } from '@/lib/modules/email/application/handle-ses-event.use-case';
import { EmailEventLockService } from '@/lib/modules/email/infrastructure/email-event-lock.service';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { sesEvent } from '../../../helpers/sns';

function makeCtx(initialStatus = 'SENT') {
  const recipients = [{ id: 'r1', email: 'person@example.com', status: initialStatus, resendEmailId: 'ses-msg-1' } as Record<string, unknown>];
  const prisma = {
    broadcastEmailRecipient: {
      findFirst: vi.fn(async ({ where }: any) => recipients.find((r) => r.resendEmailId === where.resendEmailId) ?? null),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = recipients.find((r) => r.id === where.id && r.status === where.status);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    emailSuppression: { upsert: vi.fn() },
  };
  const ctx = createAppContext({
    prisma: prisma as any,
    db: { read: prisma as any, writeTransaction: vi.fn((cb: any) => cb(prisma)) } as any,
    actor: { type: 'system', reason: 'test' },
  });
  return { ctx, prisma, recipients };
}
const run = (ctx: any, message: string, id = 'sns-1') => handleSesEvent(ctx, { snsMessageId: id, payload: JSON.parse(message) });
const bounce = (type = 'Permanent', extra: Record<string, unknown> = {}) =>
  sesEvent('Bounce', { bounce: { bounceType: type, bouncedRecipients: [{ emailAddress: 'Person@Example.com' }] }, ...extra });
const complaint = () => sesEvent('Complaint', { complaint: { complainedRecipients: [{ emailAddress: 'person@example.com' }] } });

describe('normalizeSesEvent', () => {
  it('understands event publishing and identity notifications for bounces and complaints', () => {
    expect(normalizeSesEvent(JSON.parse(bounce()))).toMatchObject({ kind: 'bounce', eventType: 'email.bounced', sesMessageId: 'ses-msg-1', recipients: ['Person@Example.com'] });
    expect(normalizeSesEvent({ notificationType: 'Complaint', mail: { messageId: 'm', destination: ['a@b.c'] }, complaint: { complainedRecipients: [{ emailAddress: 'a@b.c' }] } }))
      .toMatchObject({ kind: 'complaint', eventType: 'email.complained', recipients: ['a@b.c'] });
    expect(normalizeSesEvent(JSON.parse(bounce('Transient')))).toMatchObject({ kind: 'bounce_transient', eventType: 'email.bounced_transient' });
    expect(normalizeSesEvent(JSON.parse(bounce('Undetermined')))).toMatchObject({ kind: 'bounce_transient' });
  });

  it('falls back to mail.destination when the event lists no recipient', () => {
    expect(normalizeSesEvent(JSON.parse(sesEvent('Complaint', { complaint: {} })))).toMatchObject({ recipients: ['person@example.com'] });
  });

  it('ignores other events, unknown shapes and mail tagged for another app', () => {
    for (const type of ['Send', 'Delivery', 'Open', 'Click', 'Reject', 'DeliveryDelay']) expect(normalizeSesEvent(JSON.parse(sesEvent(type)))).toBeNull();
    expect(normalizeSesEvent({ foo: 1 })).toBeNull();
    expect(normalizeSesEvent(null)).toBeNull();
    expect(normalizeSesEvent(JSON.parse(sesEvent('Bounce', {}, 'm', { app: ['pp-support'] })))).toBeNull();
    expect(normalizeSesEvent(JSON.parse(bounce('Permanent', { mail: { messageId: 'm', destination: ['a@b.c'] } })))).not.toBeNull(); // untagged identity notification
  });
});

describe('handleSesEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(EmailEventLockService.prototype.acquireLock).mockResolvedValue('ACQUIRED');
    vi.mocked(EmailEventLockService.prototype.releaseWithSuccess).mockResolvedValue();
    vi.mocked(EmailEventLockService.prototype.releaseWithFailure).mockResolvedValue();
  });

  it('permanent bounce suppresses the address (lower-cased, source SES_SNS) and marks the recipient BOUNCED', async () => {
    const { ctx, prisma, recipients } = makeCtx();
    const result = await run(ctx, bounce());
    expect(result).toMatchObject({ ok: true, data: { received: true, accepted: true, duplicate: false } });
    expect(prisma.emailSuppression.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.emailSuppression.upsert).toHaveBeenCalledWith({
      where: { email: 'person@example.com' },
      create: { email: 'person@example.com', reason: 'BOUNCE', active: true, providerEmailId: 'ses-msg-1', source: 'SES_SNS' },
      update: { reason: 'BOUNCE', active: true, providerEmailId: 'ses-msg-1' },
    });
    expect(recipients[0].status).toBe('BOUNCED');
    expect(EmailEventLockService.prototype.acquireLock).toHaveBeenCalledWith(expect.objectContaining({ providerEventId: 'sns-1', type: 'email.bounced' }));
    expect(EmailEventLockService.prototype.releaseWithSuccess).toHaveBeenCalledWith('sns-1', { resendEmailId: 'ses-msg-1' });
    // Privacy: the lock payload carries identifiers only.
    expect(JSON.stringify(vi.mocked(EmailEventLockService.prototype.acquireLock).mock.calls)).not.toContain('example.com');
  });

  it('transient bounce is recorded only: no suppression, recipient status unchanged', async () => {
    const { ctx, prisma, recipients } = makeCtx();
    expect(await run(ctx, bounce('Transient'))).toMatchObject({ ok: true, data: { duplicate: false } });
    expect(prisma.emailSuppression.upsert).not.toHaveBeenCalled();
    expect(recipients[0].status).toBe('SENT');
    expect(EmailEventLockService.prototype.acquireLock).toHaveBeenCalledWith(expect.objectContaining({ type: 'email.bounced_transient' }));
  });

  it('complaint suppresses the address and marks the recipient COMPLAINED', async () => {
    const { ctx, prisma, recipients } = makeCtx();
    expect(await run(ctx, complaint())).toMatchObject({ ok: true });
    expect(prisma.emailSuppression.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: 'person@example.com' },
      create: expect.objectContaining({ reason: 'COMPLAINT', source: 'SES_SNS' }),
    }));
    expect(recipients[0].status).toBe('COMPLAINED');
  });

  it('a bounce of a non-broadcast mail (no recipient row) still suppresses; duplicate addresses are written once', async () => {
    const { ctx, prisma, recipients } = makeCtx();
    const message = sesEvent('Bounce', { bounce: { bounceType: 'Permanent', bouncedRecipients: [{ emailAddress: 'X@y.z' }, { emailAddress: 'x@Y.z ' }] } }, 'system-mail-1');
    await run(ctx, message);
    expect(prisma.emailSuppression.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.emailSuppression.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'x@y.z' } }));
    expect(recipients[0].status).toBe('SENT');
  });

  it('a terminal recipient is never moved (out-of-order safe)', async () => {
    const { ctx, recipients } = makeCtx('COMPLAINED');
    await run(ctx, bounce());
    expect(recipients[0].status).toBe('COMPLAINED');
  });

  it('replay of the same SNS MessageId changes nothing', async () => {
    vi.mocked(EmailEventLockService.prototype.acquireLock).mockResolvedValueOnce('ALREADY_PROCESSED');
    const { ctx, prisma, recipients } = makeCtx();
    expect(await run(ctx, bounce())).toMatchObject({ ok: true, data: { duplicate: true } });
    expect(prisma.emailSuppression.upsert).not.toHaveBeenCalled();
    expect(recipients[0].status).toBe('SENT');
  });

  it('a lock conflict returns 503 so SNS retries', async () => {
    vi.mocked(EmailEventLockService.prototype.acquireLock).mockResolvedValueOnce('CONFLICT');
    const { ctx } = makeCtx();
    expect(await run(ctx, bounce())).toMatchObject({ ok: false, error: { statusCode: 503 } });
  });

  it('a database failure is a 5xx and releases the lock as failed', async () => {
    const { ctx, prisma } = makeCtx();
    prisma.emailSuppression.upsert.mockRejectedValueOnce(new Error('DB down'));
    expect(await run(ctx, bounce())).toMatchObject({ ok: false, error: { statusCode: 500 } });
    expect(EmailEventLockService.prototype.releaseWithFailure).toHaveBeenCalledWith('sns-1', 'DB down');
    expect(EmailEventLockService.prototype.releaseWithSuccess).not.toHaveBeenCalled();
  });

  it('rejects a missing SNS MessageId and a bounce without any address', async () => {
    const { ctx } = makeCtx();
    expect(await handleSesEvent(ctx, { snsMessageId: '', payload: JSON.parse(bounce()) })).toMatchObject({ ok: false, error: { statusCode: 400 } });
    const noAddress = { eventType: 'Bounce', mail: { messageId: 'm', tags: { app: ['pawelperfect'] } }, bounce: { bounceType: 'Permanent' } };
    expect(await handleSesEvent(ctx, { snsMessageId: 'x', payload: noAddress })).toMatchObject({ ok: false, error: { statusCode: 400 } });
    expect(EmailEventLockService.prototype.acquireLock).not.toHaveBeenCalled();
  });

  it('other or foreign events return success without touching anything', async () => {
    const { ctx, prisma } = makeCtx();
    expect(await run(ctx, sesEvent('Delivery'))).toMatchObject({ ok: true, data: { ignored: true } });
    expect(await run(ctx, sesEvent('Bounce', {}, 'm', { app: ['pp-support'] }))).toMatchObject({ ok: true, data: { ignored: true } });
    expect(EmailEventLockService.prototype.acquireLock).not.toHaveBeenCalled();
    expect(prisma.emailSuppression.upsert).not.toHaveBeenCalled();
  });
});
