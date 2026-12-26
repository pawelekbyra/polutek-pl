import { AppContext } from "@/lib/modules/shared/app-context";
import { VideoStatus, type PrismaClient } from "@prisma/client";
import { MediaPolicy } from "@/lib/modules/media";
import { isHealthTokenValue } from "@/lib/api/health-token";
import { MainChannelService, MainChannelPolicy, publiclyVisibleChannelWhere } from "@/lib/modules/channel";

export interface HealthCheckResult {
  ok: boolean;
  database?: string;
  env?: Record<string, boolean>;
  content?: {
    allVideosCount: number;
    publishedVideosCount: number;
    visibleVideosCount: number;
    publicCreatorExists: boolean;
    mainChannelPublic: boolean;
    mainFeaturedVideoExists: boolean;
    mediaHostsConfigured: boolean;
  };
}

const DB_PING_TIMEOUT_MS = 3_000;
/** The public endpoint may be called by anybody, so one database answer serves everyone for this long. */
const DB_PING_REUSE_MS = 5_000;
let lastPing: { at: number; result: Promise<boolean> } | null = null;

async function pingDatabase(ctx: AppContext): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (ctx.prisma as unknown as Pick<PrismaClient, "$queryRaw">).$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("database ping timed out")), DB_PING_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function pingDatabaseShared(ctx: AppContext): Promise<boolean> {
  const at = Date.now();
  if (!lastPing || at - lastPing.at >= DB_PING_REUSE_MS) lastPing = { at, result: pingDatabase(ctx) };
  return lastPing.result;
}

/** For tests only. */
export function resetHealthPing() {
  lastPing = null;
}

/**
 * Without the token the answer is only `ok`, but it is false when the database does not answer: the server alarm
 * (health.sh) and the watchdog Worker look at the HTTP status alone (the route turns `ok: false` into 503).
 */
export async function checkHealth(
  ctx: AppContext,
  tokenProvided: string | null | undefined
): Promise<HealthCheckResult> {
  const isAuthorized = isHealthTokenValue(tokenProvided);

  if (!isAuthorized) {
    return { ok: await pingDatabaseShared(ctx) };
  }

  if (!(await pingDatabase(ctx))) return { ok: false, database: "failed" };

  const publicCreatorExists = await ctx.prisma.creator.findFirst({
    where: publiclyVisibleChannelWhere(),
    select: { id: true },
  });

  const mainChannel = await MainChannelService.getOptional(ctx);
  const mainChannelPublic = !!mainChannel && MainChannelPolicy.isPubliclyVisible(mainChannel);
  const publicWhere = {
    status: VideoStatus.PUBLISHED,
    creatorId: mainChannel?.id || 'none',
    creator: publiclyVisibleChannelWhere(),
    ...MediaPolicy.visiblePublishedAtFilter(ctx.now()),
  };

  const [
    allVideosCount,
    publishedVideosCount,
    visibleVideosCount,
    mainFeaturedVideoExists,
  ] = await Promise.all([
    ctx.prisma.video.count(),
    ctx.prisma.video.count({ where: { status: VideoStatus.PUBLISHED } }),
    ctx.prisma.video.count({ where: publicWhere }),
    ctx.prisma.video.findFirst({
      where: { ...publicWhere, isMainFeatured: true },
    }),
  ]);

  return {
    ok: true,
    database: "ok",
    env: {
      DATABASE_URL: !!process.env.DATABASE_URL,
      DATABASE_URL_UNPOOLED: !!process.env.DATABASE_URL_UNPOOLED,
      BETTER_AUTH_SECRET: !!process.env.BETTER_AUTH_SECRET,
      STRIPE_SECRET_KEY: !!process.env.STRIPE_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET: !!process.env.STRIPE_WEBHOOK_SECRET,
    },
    content: {
      allVideosCount,
      publishedVideosCount,
      visibleVideosCount,
      publicCreatorExists: !!publicCreatorExists,
      mainChannelPublic,
      mainFeaturedVideoExists: !!mainFeaturedVideoExists,
      mediaHostsConfigured: MediaPolicy.getAllowedMediaHosts(process.env).size > 0,
    },
  };
}
