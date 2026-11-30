/**
 * DP03/DP04 on a real Postgres: money operations of the panel need a sign-in from the last 10 minutes.
 * A REAL signed Cloudflare Access token (verified by the real access-session code, only the key set is local)
 * issued an hour ago passes the general 12 h rule but is refused for a refund, the refusal is written to the
 * AuditLog, and nothing reaches Stripe or the payment. No payment request is ever sent.
 *
 *   DATABASE_URL=postgresql://... npx vitest run --config vitest.postgres.config.ts tests/postgres/admin-money-reauth.pg.test.ts
 */
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const k = vi.hoisted(() => ({ headers: new Headers(), getKey: undefined as unknown, stripe: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => k.headers }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/modules/payments/infrastructure/stripe-client", async (orig) => ({ ...(await orig<object>()), getStripeClient: k.stripe }));
vi.mock("@admin/lib/auth/access-session", async (orig) => {
  const real = await orig<typeof import("@admin/lib/auth/access-session")>();
  return { ...real, resolveAccessSession: (h: Headers) => real.resolveAccessSession(h, { getKey: k.getKey as never }) };
});

import { openGate } from "@admin/lib/actions/gate";
import { resetRateLimits } from "@admin/lib/actions/rate-limit";
import { refundAction } from "@admin/app/(panel)/przychody/actions";
import { resetAccessSessionMemory } from "@admin/lib/auth/access-session";

const prisma = new PrismaClient();
const RUN = `pg-money-${Date.now().toString(36)}`;
const owner = `${RUN}-owner@example.test`;
const TEAM = "https://pawelperfect.cloudflareaccess.com";
const AUD = "aud-pg-money";
const rule = { key: "money", max: 50, windowMs: 60_000 };
let key: CryptoKey;

const useToken = async (agoSeconds: number) => {
  const iat = Math.floor(Date.now() / 1000) - agoSeconds;
  const t = await new SignJWT({ email: owner }).setProtectedHeader({ alg: "RS256", kid: "k" }).setIssuer(TEAM).setAudience(AUD).setSubject("s").setIssuedAt(iat).setExpirationTime(iat + 43_200).sign(key);
  k.headers = new Headers({ "cf-access-jwt-assertion": t, "cf-connecting-ip": "203.0.113.9", "cf-ray": RUN });
};

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CF_ACCESS_TEAM_DOMAIN", TEAM);
  vi.stubEnv("CF_ACCESS_AUD", AUD);
  vi.stubEnv("ADMIN_OWNER_EMAIL", owner);
  vi.stubEnv("ADMIN_ACCESS_EMAILS", owner);
  vi.stubEnv("ADMIN_AUTH_MODE", "access");
  const pair = await generateKeyPair("RS256", { extractable: true });
  key = pair.privateKey as CryptoKey;
  k.getKey = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k", alg: "RS256" }] });
});
beforeEach(() => {
  resetRateLimits();
  resetAccessSessionMemory();
  k.stripe.mockReset();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.adminUser.deleteMany({ where: { email: owner } });
  await prisma.$disconnect();
});

describe("money confirmation (DP03/DP04) with a real signed Access token", () => {
  it("refuses a refund on a token issued an hour ago, audits the refusal and never reaches Stripe", async () => {
    await useToken(3600);
    const general = await openGate({ path: "/przychody", rate: rule, stepUp: true });
    expect(general.ok).toBe(true); // still fine for the 12 h class of actions
    const res = await refundAction({ paymentId: `${RUN}-nope`, mode: "full", stripeReason: "requested_by_customer", note: "test odmowy", idempotencyKey: "0b9a6a8e-1111-4222-8333-123456789abc" });
    expect(res).toMatchObject({ ok: false, code: "STEP_UP_REQUIRED" });
    expect(k.stripe).not.toHaveBeenCalled();
    const admin = await prisma.adminUser.findUnique({ where: { email: owner }, select: { id: true } });
    const rows = await prisma.auditLog.findMany({ where: { action: "ADMIN_MONEY_REAUTH_REQUIRED", targetId: admin!.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorUserId: admin!.id, actorType: "admin", targetType: "AdminUser", ip: "203.0.113.9", requestId: RUN });
    expect(rows[0].metadata).toMatchObject({ operation: "refund", authMode: "access" });
    expect(JSON.stringify(rows[0])).not.toMatch(/eyJ|idempotency|test odmowy/);
    expect(await prisma.auditLog.count({ where: { targetId: `${RUN}-nope` } })).toBe(0);
  });

  it("lets a token issued a minute ago through the money gate", async () => {
    await useToken(60);
    const gate = await openGate({ path: "/przychody", rate: rule, stepUp: "money", operation: "refund" });
    expect(gate.ok).toBe(true);
  });
});
