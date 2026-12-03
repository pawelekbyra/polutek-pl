import { createSign, generateKeyPairSync, sign } from 'node:crypto';
import { buildStringToSign, type SnsMessage } from '@/lib/modules/email/infrastructure/sns-verifier';

/**
 * Test-only SNS signer: a throwaway RSA key generated at run time and a self-signed X.509 certificate built here in
 * plain DER (no openssl binary, no key material in the repository), plus signed SNS messages.
 */

function derLength(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, content: Buffer) => Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
/** Minimal DER INTEGER for a small non-negative number (no superfluous leading zero bytes). */
function int(value: number): Buffer {
  const bytes: number[] = [];
  for (let v = value; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  if (bytes.length === 0 || bytes[0] & 0x80) bytes.unshift(0x00);
  return tlv(0x02, Buffer.from(bytes));
}
function oid(dotted: string): Buffer {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [a * 40 + b];
  for (const part of rest) {
    const chunk: number[] = [part & 0x7f];
    for (let v = part >> 7; v > 0; v >>= 7) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}
const utcTime = (date: Date) => tlv(0x17, Buffer.from(`${date.toISOString().slice(2, 19).replace(/[-T:]/g, '')}Z`, 'ascii'));
const name = (cn: string) => seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn, 'utf8')))));

export function createTestSigner(validDays = 2) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const algorithm = seq(oid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00])); // sha256WithRSAEncryption
  const notBefore = new Date(Date.now() - 60_000);
  const notAfter = new Date(Date.now() + validDays * 86_400_000);
  const tbs = seq(
    tlv(0xa0, int(2)), // version v3
    int(1 + Math.floor(Math.random() * 0xfffffe)),
    algorithm,
    name('sns.amazonaws.com'),
    seq(utcTime(notBefore), utcTime(notAfter)),
    name('sns.amazonaws.com'),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', tbs, privateKey);
  const der = seq(tbs, algorithm, tlv(0x03, Buffer.concat([Buffer.from([0x00]), signature])));
  const body = der.toString('base64').match(/.{1,64}/g)!.join('\n');
  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certificate: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`,
  };
}

export const TOPIC = 'arn:aws:sns:eu-north-1:123456789012:ses-events';
export const CERT_URL = 'https://sns.eu-north-1.amazonaws.com/SimpleNotificationService-0123456789abcdef0123456789abcdef.pem';

export function signedSnsMessage(
  signer: { privateKey: string },
  overrides: Partial<SnsMessage> & { Type?: SnsMessage['Type'] } = {},
  version: '1' | '2' = '2',
): SnsMessage {
  const type = overrides.Type ?? 'Notification';
  const base: Record<string, unknown> = {
    Type: type,
    MessageId: 'msg-0001',
    TopicArn: TOPIC,
    Message: '{"hello":"world"}',
    Timestamp: new Date().toISOString(),
    SignatureVersion: version,
    SigningCertURL: CERT_URL,
    ...(type !== 'Notification'
      ? { Token: 'token-123', SubscribeURL: `https://sns.eu-north-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${encodeURIComponent(TOPIC)}&Token=token-123` }
      : {}),
    ...overrides,
  };
  const signer2 = createSign(version === '1' ? 'RSA-SHA1' : 'RSA-SHA256');
  signer2.update(buildStringToSign(base, type), 'utf8');
  base.Signature = signer2.sign(signer.privateKey, 'base64');
  return base as unknown as SnsMessage;
}

/** An SES event-publishing payload as SNS carries it in `Message`. */
export function sesEvent(
  eventType: string,
  extra: Record<string, unknown> = {},
  messageId = 'ses-msg-1',
  tags: Record<string, string[]> | undefined = { app: ['pawelperfect'] },
) {
  return JSON.stringify({ eventType, mail: { messageId, destination: ['person@example.com'], ...(tags ? { tags } : {}) }, ...extra });
}
