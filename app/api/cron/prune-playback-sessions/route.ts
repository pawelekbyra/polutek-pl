import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createAppContext } from "@/lib/modules/shared/app-context";
import { pruneOldPlaybackEvents, pruneStalePlaybackSessions } from "@/lib/modules/video";

export const dynamic = "force-dynamic";

/**
 * Daily: deletes uncounted playback sessions older than 30 days and raw playback events older than 90 days.
 * The event deletion is DRY-RUN BY DEFAULT (owner's rule for new destructive crons): it only counts and logs
 * what it would delete. It deletes only with `?apply=1` (set via CRON_QUERY=apply=1 in the systemd drop-in,
 * see docs/operations/CRON-DRYRUN-TO-LIVE.md); `?dryRun=1` always wins over `apply=1`.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const expectedToken = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (!process.env.CRON_SECRET || authHeader.length !== expectedToken.length || !timingSafeEqual(Buffer.from(authHeader), Buffer.from(expectedToken))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ctx = createAppContext({ actor: { type: "system", reason: "prune-playback-sessions-cron" } });
  const result = await pruneStalePlaybackSessions({}, ctx);

  if (!result.ok) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }

  const params = req.nextUrl.searchParams;
  const apply = params.get("apply") === "1" && params.get("dryRun") !== "1";
  const events = await pruneOldPlaybackEvents({ dryRun: !apply }, ctx);
  if (!events.ok) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }

  return NextResponse.json({ ...result.data, events: events.data });
}
