/**
 * Rollback of one video to the HLS version it played before (e.g. after the watermark re-encode,
 * docs/operations/WATERMARK-BACKFILL.md §4). Run inside the encoder container:
 *   npx tsx scripts/ops/restore-video-version.ts <videoId>              (shows versions and what would be restored)
 *   npx tsx scripts/ops/restore-video-version.ts <videoId> --apply      (re-activates the asset of the latest PREVIOUS route)
 *   npx tsx scripts/ops/restore-video-version.ts <videoId> <assetId> --apply   (re-activates that exact asset)
 * Uses the same VideoPlaybackRouteService.activateRoute as the worker (activatedBy ADMIN, audit
 * VIDEO_PLAYBACK_ROUTE_ACTIVATED). Deletes nothing: the version it switches away from stays in R2 and can be
 * re-activated the same way.
 */
import { prisma } from "@/lib/prisma";
import { createAppContext } from "@/lib/modules/shared/app-context";
import { VideoPlaybackRouteService } from "@/lib/modules/video";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const [videoId, explicitAssetId] = args.filter((a) => !a.startsWith("--"));
if (!videoId) throw new Error("usage: restore-video-version.ts <videoId> [assetId] [--apply]");

async function main() {
  const video = await prisma.video.findUniqueOrThrow({ where: { id: videoId }, select: { id: true, slug: true, activePlaybackRouteId: true } });
  const routes = await prisma.videoPlaybackRoute.findMany({
    where: { videoId },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, assetId: true, createdAt: true, asset: { select: { objectKey: true, processingState: true, cleanupPendingAt: true } } },
  });
  for (const r of routes) console.log(`${r.status.padEnd(8)} ${r.createdAt.toISOString()} asset=${r.assetId} ${r.asset?.objectKey ?? "?"} ${r.asset?.processingState ?? ""}`);

  const active = routes.find((r) => r.id === video.activePlaybackRouteId);
  const target = explicitAssetId ?? routes.find((r) => r.status === "PREVIOUS" && r.assetId !== active?.assetId && r.asset?.processingState === "READY" && !r.asset.cleanupPendingAt)?.assetId;
  if (!target) throw new Error("no previous READY asset to restore");
  if (target === active?.assetId) throw new Error("that asset is already active");
  console.log(`${apply ? "restoring" : "would restore (add --apply)"} ${video.slug}: ${active?.asset?.objectKey ?? "none"} -> asset ${target}`);
  if (!apply) return;

  const owner = await prisma.adminUser.findFirstOrThrow({ where: { role: "OWNER" }, select: { id: true } });
  const ctx = createAppContext({ prisma, actor: { type: "admin", userId: owner.id } });
  const route = await new VideoPlaybackRouteService().activateRoute({ videoId, assetId: target, activatedBy: "ADMIN", reason: "operator rollback: restore-video-version.ts" }, ctx);
  console.log(JSON.stringify({ videoId, routeId: route.id, assetId: target }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
