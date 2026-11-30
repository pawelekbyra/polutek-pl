import { auth } from "@/lib/auth/server";
import { authUnavailableError } from "@/lib/auth/availability";
import { AppError } from "@/lib/errors";
import { Actor } from "@/lib/modules/shared/actor";
import { prisma } from "@/lib/prisma";


/**
 * Admin = `User.role === ADMIN` in our database, nothing else. On the public site the role is only a
 * flag (draft previews, the owner's menu link to the panel); the panel at admin.pawelperfect.com has its
 * own accounts and sign-in. There is no e-mail bootstrap any more (ADMIN_EMAILS was removed in phase 5,
 * docs/architecture/admin-phase5.md): the role is changed with changeUserRoleAsAdmin or the ops script.
 */
function isAdminUser(user: { role: string }): boolean {
  return user.role === "ADMIN";
}

type ActorResolverOptions = {
  allowGuest?: boolean;
  /**
   * DP06: viewing paths only. While the session lookup fails, accept the identity verified in the last
   * few minutes (lib/auth/session-fallback.ts). Such an actor is never an admin.
   */
  allowDegraded?: boolean;
  /**
   * DP06: money (payments, Premium purchase). Reads the session row itself (no cookie cache) and refuses
   * with 503 AUTH_UNAVAILABLE when the lookup fails, instead of treating the caller as a guest.
   */
  money?: boolean;
};

export async function resolveDbBackedActor(userId: string): Promise<Actor> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isDeleted: true, onboardingPending: true },
  });

  if (!user || user.isDeleted) {
    throw new AppError("Forbidden", 403, "FORBIDDEN");
  }

  if (isAdminUser(user)) {
    return { type: "admin", userId };
  }

  // Server-side half of the first-sign-in dialog (audit AUTH-11): see Actor.onboardingPending.
  return user.onboardingPending ? { type: "user", userId, onboardingPending: true } : { type: "user", userId };
}

async function resolveDbBackedAdminActor(
  userId: string,
): Promise<{ type: "admin"; userId: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isDeleted: true },
  });

  if (!user || user.isDeleted) {
    throw new AppError("Forbidden", 403, "FORBIDDEN");
  }

  if (isAdminUser(user)) {
    return { type: "admin", userId };
  }

  throw new AppError("Forbidden: Admin access required", 403, "FORBIDDEN");
}

/**
 * Builds a server-side Actor from the Better Auth session plus current local DB truth.
 *
 * The session confirms identity. The local DB confirms role/account status. Nothing in
 * the session cookie is authoritative for roles.
 * Patron state is resolved from the current DB read model without changing
 * PatronGrant semantics.
 */
export async function getActorFromAuth(
  options: ActorResolverOptions = { allowGuest: true },
): Promise<Actor> {
  const session = options.money
    ? await auth({ fresh: true })
    : await auth(options.allowDegraded ? { allowDegraded: true } : {});
  if (options.money && session.unavailable) throw authUnavailableError();
  const { userId } = session;
  if (!userId) {
    if (options.allowGuest === false) {
      throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    }
    return { type: "guest" };
  }

  const actor = await resolveDbBackedActor(userId);
  // An identity remembered during an outage never carries the admin role (no draft previews, no admin
  // reads): it is enough to watch, nothing more.
  if (session.degraded && actor.type === "admin") return { type: "user", userId };
  return actor;
}

export async function requireAdminActor(): Promise<{
  type: "admin";
  userId: string;
}> {
  const session = await auth({ fresh: true });
  // DP06: fail closed with a clear 503 (not a misleading 401) when the session lookup is down.
  if (session.unavailable) throw authUnavailableError();
  if (!session.userId) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }
  return resolveDbBackedAdminActor(session.userId);
}

export async function requireActorFromAuth(): Promise<
  Exclude<Actor, { type: "guest" }>
> {
  return getActorFromAuth({ allowGuest: false }) as Promise<
    Exclude<Actor, { type: "guest" }>
  >;
}
