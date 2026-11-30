import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createAppContext } from "@/lib/modules/shared/app-context";
import { purgeExpiredDeletions } from "@/lib/modules/account-lifecycle";

export const dynamic = "force-dynamic";

/**
 * Daily (DP02, K26): purges channels whose 30-day grace period is over (videos through the existing STORAGE_CLEANUP
 * job, Creator kept as an anonymous tombstone) and completes channel owners' scheduled account deletions.
 * `?dryRun=1` only counts the candidates and changes nothing.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const expectedToken = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (!process.env.CRON_SECRET || authHeader.length !== expectedToken.length || !timingSafeEqual(Buffer.from(authHeader), Buffer.from(expectedToken))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ctx = createAppContext({ actor: { type: "system", reason: "purge-expired-deletions-cron" } });
  const result = await purgeExpiredDeletions({ dryRun: req.nextUrl.searchParams.get("dryRun") === "1" }, ctx);
  if (!result.ok) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
  return NextResponse.json(result.data);
}
