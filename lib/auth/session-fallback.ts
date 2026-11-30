import { createHash } from "node:crypto";
import { getSessionCookie } from "better-auth/cookies";
import { SESSION_COOKIE_PREFIX } from "./config";
import type { ServerSession } from "./server";

/**
 * DP06 / K09: short-lived "last verified session" memory, used only while the session lookup itself
 * fails (Better Auth or its session table unreachable, timeouts). Viewers who were verified a moment
 * ago keep watching; nothing else changes:
 *
 * - Only an identity is kept (the same profile the session already returned), never a role, Premium or
 *   any other permission. Those are still read from the database by the caller, as always.
 * - An entry is used for at most AUTH_DEGRADED_GRACE_SECONDS after its last SUCCESSFUL verification and
 *   never past the session's own end. A revoked session (sign-out elsewhere, password reset, deletion) is
 *   therefore honoured for at most that long, and only while the lookup is failing.
 * - A lookup that answers "no session" drops the entry at once.
 * - Callers opt in (`auth({ allowDegraded: true })`), only on paths that let a viewer watch. Money, the
 *   admin role and account changes use a fresh lookup and refuse with 503 instead (lib/auth/availability.ts).
 *
 * Per process and in memory: a restart empties it (viewers then see the guest view until the lookup works).
 * The key is a SHA-256 of the session cookie, so the memory never holds a usable token.
 */
export const AUTH_DEGRADED_GRACE_SECONDS = 10 * 60;
const MAX_ENTRIES = 5_000;

type Entry = { session: ServerSession; verifiedAt: number };
const entries = new Map<string, Entry>();

/** Hash of the session cookie of these request headers, or null when there is none. */
export function sessionCookieKey(requestHeaders: Headers): string | null {
  let value: string | null = null;
  try {
    value = getSessionCookie(requestHeaders, { cookiePrefix: SESSION_COOKIE_PREFIX });
  } catch {
    value = null;
  }
  return value ? createHash("sha256").update(value).digest("hex") : null;
}

export function rememberVerifiedSession(key: string | null, session: ServerSession, now: number = Date.now()) {
  if (!key || !session.userId || !session.user) return;
  entries.delete(key); // re-insert so the Map order stays "least recently verified first"
  while (entries.size >= MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  const { degraded: _degraded, unavailable: _unavailable, ...clean } = session;
  entries.set(key, { session: clean, verifiedAt: now });
}

export function forgetVerifiedSession(key: string | null) {
  if (key) entries.delete(key);
}

/** The session verified for this cookie within the grace window, or null. */
export function recallVerifiedSession(key: string | null, now: number = Date.now()): ServerSession | null {
  if (!key) return null;
  const entry = entries.get(key);
  if (!entry) return null;
  const expiresAt = entry.session.sessionExpiresAt ? new Date(entry.session.sessionExpiresAt).getTime() : null;
  const tooOld = now - entry.verifiedAt > AUTH_DEGRADED_GRACE_SECONDS * 1000;
  const sessionEnded = expiresAt !== null && !Number.isNaN(expiresAt) && expiresAt <= now;
  if (tooOld || sessionEnded) {
    entries.delete(key);
    return null;
  }
  return entry.session;
}

/** Test hook. */
export function resetVerifiedSessionsForTests() {
  entries.clear();
}
