// DP06 / K09: what happens when the session lookup (Better Auth / its session table) is down.
// Viewers verified a moment ago keep watching (degraded, short limit); money, admin and role changes
// fail closed with 503 AUTH_UNAVAILABLE. The outage is simulated by a getSession that throws.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getSession: vi.fn(),
  alert: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: { api: { getSession: h.getSession } } }));
vi.mock("@/lib/observability", () => ({ recordAlert: h.alert }));

import { getAuth } from "@/lib/auth/server";
import { AUTH_DEGRADED_GRACE_SECONDS, resetVerifiedSessionsForTests } from "@/lib/auth/session-fallback";
import { AUTH_UNAVAILABLE_CODE, authUnavailableResponse } from "@/lib/auth/availability";

const COOKIE_A = "pp.session_token=tokenA.sigA";
const COOKIE_B = "pp.session_token=tokenB.sigB";

function req(cookie: string | null) {
  return new Request("http://localhost/", { headers: cookie ? { cookie } : {} });
}

function validSession(userId = "u1", expiresInMs = 24 * 3600_000) {
  return {
    session: { id: `s-${userId}`, expiresAt: new Date(Date.now() + expiresInMs) },
    user: { id: userId, email: `${userId}@example.com`, name: "Widz", image: null, emailVerified: true },
  };
}

const outage = () => Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {});
const apiError = (statusCode: number) => Object.assign(new Error("FAILED_TO_GET_SESSION"), { statusCode });

beforeEach(() => {
  vi.resetAllMocks();
  resetVerifiedSessionsForTests();
});
afterEach(() => vi.useRealTimers());

describe("session lookup outage: viewers (degraded, opt-in only)", () => {
  it("keeps a viewer verified a moment ago signed in for viewing paths, marked degraded", async () => {
    // lib/auth/server.ts sends at most one outage alert a minute (module-level lastAlertAt). Another test in this file
    // may have sent one moments ago, so move the clock well past that window; the assertion below then does not
    // depend on test order.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    h.getSession.mockResolvedValueOnce(validSession());
    expect((await getAuth(req(COOKIE_A), { allowDegraded: true })).userId).toBe("u1");

    h.getSession.mockRejectedValueOnce(outage());
    const during = await getAuth(req(COOKIE_A), { allowDegraded: true });
    expect(during).toMatchObject({ userId: "u1", degraded: true });
    expect(during.unavailable).toBeUndefined();
    expect(h.alert).toHaveBeenCalledWith("auth.session_lookup_unavailable", { degraded: true });
  });

  it("does not hand the remembered identity to callers that did not ask for it", async () => {
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));
    h.getSession.mockRejectedValueOnce(outage());
    const plain = await getAuth(req(COOKIE_A));
    expect(plain).toMatchObject({ userId: null, user: null, unavailable: true });
    expect(plain.degraded).toBeUndefined();
  });

  it("never uses the memory for a fresh lookup (admin, money, account)", async () => {
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));
    h.getSession.mockRejectedValueOnce(outage());
    expect(await getAuth(req(COOKIE_A), { fresh: true, allowDegraded: true })).toMatchObject({ userId: null, unavailable: true });
  });

  it("stops after the grace limit since the last successful verification", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));

    vi.setSystemTime(new Date(Date.now() + (AUTH_DEGRADED_GRACE_SECONDS - 5) * 1000));
    h.getSession.mockRejectedValueOnce(outage());
    expect((await getAuth(req(COOKIE_A), { allowDegraded: true })).userId).toBe("u1");

    vi.setSystemTime(new Date(Date.now() + 10_000));
    h.getSession.mockRejectedValueOnce(outage());
    expect(await getAuth(req(COOKIE_A), { allowDegraded: true })).toMatchObject({ userId: null, unavailable: true });
  });

  it("never outlives the session's own end", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    h.getSession.mockResolvedValueOnce(validSession("u1", 60_000));
    await getAuth(req(COOKIE_A));
    vi.setSystemTime(new Date(Date.now() + 61_000));
    h.getSession.mockRejectedValueOnce(outage());
    expect((await getAuth(req(COOKIE_A), { allowDegraded: true })).userId).toBeNull();
  });

  it("forgets a session the lookup reported as gone (revocation is not bypassed afterwards)", async () => {
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));
    h.getSession.mockResolvedValueOnce(null); // signed out elsewhere / revoked
    expect((await getAuth(req(COOKIE_A))).userId).toBeNull();
    h.getSession.mockRejectedValueOnce(outage());
    expect((await getAuth(req(COOKIE_A), { allowDegraded: true })).userId).toBeNull();
  });

  it("treats a 4xx answer as 'no session', not as an outage", async () => {
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));
    h.getSession.mockRejectedValueOnce(apiError(401));
    const result = await getAuth(req(COOKIE_A), { allowDegraded: true });
    expect(result).toEqual({ userId: null, sessionId: null, user: null });
    h.getSession.mockRejectedValueOnce(outage());
    expect((await getAuth(req(COOKIE_A), { allowDegraded: true })).userId).toBeNull();
  });

  it("is bound to the exact session cookie: another cookie or no cookie gets nothing", async () => {
    h.getSession.mockResolvedValueOnce(validSession());
    await getAuth(req(COOKIE_A));
    h.getSession.mockRejectedValue(outage());
    expect((await getAuth(req(COOKIE_B), { allowDegraded: true })).userId).toBeNull();
    expect((await getAuth(req(null), { allowDegraded: true })).userId).toBeNull();
  });

  it("answers a guest (never 'unavailable' state with an identity) when nobody was verified before", async () => {
    h.getSession.mockRejectedValueOnce(apiError(500));
    expect(await getAuth(req(COOKIE_A), { allowDegraded: true })).toMatchObject({ userId: null, unavailable: true });
  });
});

describe("authUnavailableResponse", () => {
  it("is a 503 with a readable Polish message and no caching", async () => {
    const res = authUnavailableResponse();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.error).toBe(AUTH_UNAVAILABLE_CODE);
    expect(body.message).toMatch(/Logowanie jest chwilowo niedostępne/);
  });
});
