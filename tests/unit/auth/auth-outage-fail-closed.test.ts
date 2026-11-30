// DP06 / K09, fail-closed half: with the session lookup down, money routes, the admin role and the
// actor used for payments refuse with 503 AUTH_UNAVAILABLE and never reach the payment operator.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  auth: vi.fn(),
  prisma: { user: { findUnique: vi.fn() } },
  createCheckoutIntent: vi.fn(),
  getOwnedPaymentStatus: vi.fn(),
  rateLimit: vi.fn(async () => ({ success: true, remaining: 9 })),
}));

vi.mock("@/lib/auth/server", () => ({ auth: h.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: h.rateLimit }));
vi.mock("@/lib/modules/payments", () => ({
  createCheckoutIntent: h.createCheckoutIntent,
  getOwnedPaymentStatus: h.getOwnedPaymentStatus,
}));
vi.mock("@/lib/modules/patron-zone", () => ({ viewerPassState: vi.fn() }));
vi.mock("@/lib/modules/users", () => ({ getOrCreateCurrentUser: vi.fn(), recordTermsAcceptance: vi.fn() }));
vi.mock("@/lib/payments/currency-settings", () => ({ validatePaymentAmountMinorAsync: vi.fn() }));

import { getActorFromAuth, requireAdminActor } from "@/lib/api/auth";
import { POST as createIntent } from "@/app/api/checkout/create-intent/route";
import { GET as paymentStatus } from "@/app/api/payments/[paymentId]/route";

const UNAVAILABLE = { userId: null, sessionId: null, user: null, unavailable: true };

beforeEach(() => vi.clearAllMocks());

describe("money routes during an auth outage", () => {
  it("create-intent answers 503 with an explanation and never creates a payment", async () => {
    h.auth.mockResolvedValue(UNAVAILABLE);
    const res = await createIntent(new NextRequest("http://localhost/api/checkout/create-intent", { method: "POST", body: "{}" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("AUTH_UNAVAILABLE");
    expect(h.auth).toHaveBeenCalledWith({ fresh: true });
    expect(h.createCheckoutIntent).not.toHaveBeenCalled();
    expect(h.rateLimit).not.toHaveBeenCalled();
  });

  it("payment status answers 503 and does not ask Stripe", async () => {
    h.auth.mockResolvedValue(UNAVAILABLE);
    const res = await paymentStatus(new NextRequest("http://localhost/api/payments/p1"), { params: Promise.resolve({ paymentId: "p1" }) });
    expect(res.status).toBe(503);
    expect(h.getOwnedPaymentStatus).not.toHaveBeenCalled();
  });

  it("a plain signed-out caller still gets 401 (no outage)", async () => {
    h.auth.mockResolvedValue({ userId: null, sessionId: null, user: null });
    const res = await paymentStatus(new NextRequest("http://localhost/api/payments/p1"), { params: Promise.resolve({ paymentId: "p1" }) });
    expect(res.status).toBe(401);
  });
});

describe("actor resolution during an auth outage", () => {
  it("money actor (Premium purchase): fresh lookup, 503 AUTH_UNAVAILABLE", async () => {
    h.auth.mockResolvedValue(UNAVAILABLE);
    await expect(getActorFromAuth({ money: true })).rejects.toMatchObject({ statusCode: 503, code: "AUTH_UNAVAILABLE" });
    expect(h.auth).toHaveBeenCalledWith({ fresh: true });
    expect(h.prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("admin role and role changes (requireAdminActor): 503, never a guessed admin", async () => {
    h.auth.mockResolvedValue(UNAVAILABLE);
    await expect(requireAdminActor()).rejects.toMatchObject({ statusCode: 503, code: "AUTH_UNAVAILABLE" });
    expect(h.prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("a remembered (degraded) identity of an ADMIN is only a plain viewer", async () => {
    h.auth.mockResolvedValue({ userId: "a1", sessionId: "s1", user: null, degraded: true });
    h.prisma.user.findUnique.mockResolvedValue({ id: "a1", role: "ADMIN", isDeleted: false, onboardingPending: false });
    expect(await getActorFromAuth({ allowDegraded: true })).toEqual({ type: "user", userId: "a1" });
    expect(h.auth).toHaveBeenCalledWith({ allowDegraded: true });
  });

  it("a remembered identity of a deleted account is still refused (the DB has the last word)", async () => {
    h.auth.mockResolvedValue({ userId: "u1", sessionId: "s1", user: null, degraded: true });
    h.prisma.user.findUnique.mockResolvedValue({ id: "u1", role: "USER", isDeleted: true });
    await expect(getActorFromAuth({ allowDegraded: true })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("without the opt-in, an outage makes the caller a guest (as before)", async () => {
    h.auth.mockResolvedValue(UNAVAILABLE);
    expect(await getActorFromAuth()).toEqual({ type: "guest" });
    expect(h.auth).toHaveBeenCalledWith({});
  });
});
