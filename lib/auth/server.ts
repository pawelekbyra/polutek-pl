import { cache } from "react";
import { headers } from "next/headers";
import { logger } from "@/lib/logger";
import { recordAlert } from "@/lib/observability";
import { forgetVerifiedSession, recallVerifiedSession, rememberVerifiedSession, sessionCookieKey } from "./session-fallback";

/**
 * The only place server code asks "who is signed in?". Everything else (route handlers, server
 * components, actions) goes through `auth()` / `getAuth()` here, or through lib/api/auth.ts for
 * the DB-backed actor, so Better Auth stays an implementation detail.
 */

export type ServerSessionUser = {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  emailVerified: boolean;
  language?: string | null;
  onboardingPending?: boolean | null;
  twoFactorEnabled?: boolean | null;
  createdAt?: Date | string | null;
};

export type ServerSession = {
  userId: string | null;
  sessionId: string | null;
  /** When the session ends (used only to hand the browser its own session, never a secret). */
  sessionExpiresAt?: Date | null;
  user: ServerSessionUser | null;
  /**
   * DP06: the session lookup failed and this identity comes from the short-lived memory of the last
   * successful verification (lib/auth/session-fallback.ts). Only callers that asked for it get it.
   */
  degraded?: true;
  /** DP06: the session lookup failed and no identity could be confirmed (the caller sees a guest). */
  unavailable?: true;
};

export type AuthReadOptions = {
  /** Bypass Better Auth's cookie cache: every call reads the session row (admin, money, account). */
  fresh?: boolean;
  /**
   * DP06: when the lookup fails, accept the identity verified for this cookie in the last few minutes
   * (viewing paths only; never together with `fresh`).
   */
  allowDegraded?: boolean;
};

const EMPTY: ServerSession = { userId: null, sessionId: null, user: null };

/**
 * A Better Auth error with a 4xx status is an answer about THIS session (e.g. it was deleted while being
 * refreshed), not an outage: it means "no session". Anything else (5xx, a thrown database or network
 * error) means the lookup itself is unavailable.
 */
function isOutage(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return !(typeof status === "number" && status >= 400 && status < 500);
}

let lastAlertAt = 0;
function reportOutage(error: unknown, usedFallback: boolean) {
  const message = error instanceof Error ? error.message : String(error);
  logger.warn("[auth] session lookup failed", message);
  const now = Date.now();
  if (now - lastAlertAt < 60_000) return; // one alert a minute is enough of a signal
  lastAlertAt = now;
  recordAlert("auth.session_lookup_unavailable", { degraded: usedFallback });
}

async function readSession(requestHeaders: Headers, options: AuthReadOptions): Promise<ServerSession> {
  const fresh = options.fresh === true;
  const key = sessionCookieKey(requestHeaders);
  try {
    // Loaded on first use so modules that only import this file (and tests that mock the
    // database) do not pay for initializing Better Auth and its plugins.
    const { auth: betterAuthInstance } = await import("./auth");
    const result = await betterAuthInstance.api.getSession({
      headers: requestHeaders,
      query: fresh ? { disableCookieCache: true } : undefined,
    });
    if (!result?.user?.id) {
      forgetVerifiedSession(key);
      return EMPTY;
    }
    const user = result.user as unknown as ServerSessionUser;
    const expiresAt = (result.session as { expiresAt?: Date | string } | undefined)?.expiresAt;
    const session: ServerSession = {
      userId: user.id,
      sessionId: result.session?.id ?? null,
      sessionExpiresAt: expiresAt ? new Date(expiresAt) : null,
      user,
    };
    rememberVerifiedSession(key, session);
    return session;
  } catch (error) {
    if (!isOutage(error)) {
      forgetVerifiedSession(key);
      return EMPTY;
    }
    const fallback = fresh ? null : recallVerifiedSession(key);
    reportOutage(error, fallback !== null);
    if (fallback) return { ...fallback, degraded: true };
    return { ...EMPTY, unavailable: true };
  }
}

/** A remembered identity reaches only the callers that asked for it; everybody else sees "unavailable". */
function forCaller(session: ServerSession, options: AuthReadOptions): ServerSession {
  if (session.degraded && options.allowDegraded !== true) return { ...EMPTY, unavailable: true };
  return session;
}

/**
 * One session read per server render: the layout, the page, metadata and every server component
 * of the same request share it (React `cache` is request-scoped). Outside a render (route
 * handlers, server actions) `cache` does not memoize, so each call reads the session again.
 */
const readRequestSession = cache(async (fresh: boolean): Promise<ServerSession> => {
  return readSession(await headers(), { fresh });
});

/** Session of the current request (route handlers, server components, actions). */
export async function auth(options: AuthReadOptions = {}): Promise<ServerSession> {
  return forCaller(await readRequestSession(options.fresh === true), options);
}

/** Session for an explicit request object (e.g. when headers() is not available). */
export async function getAuth(request: Request, options: AuthReadOptions = {}): Promise<ServerSession> {
  return forCaller(await readSession(request.headers, options), options);
}

/** Signed-in user's session profile, or null. */
export async function currentUser(): Promise<ServerSessionUser | null> {
  return (await auth()).user;
}
