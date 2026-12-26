import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { newUserNotificationRecipient, sendOperatorEmail } from "@/lib/modules/email";
import { DurableJobRepository } from "@/lib/modules/shared/durable-job.repository";
import { runDurableJobs, type DurableJobStore, type JobHandler, type RunJobsResult } from "@/lib/modules/shared/durable-job";
import { buildModerationDigestEmail, digestWindows, parseDigestWindow, type DigestCounts, type DigestTopic } from "../domain/moderation-digest";

/**
 * Tells the owner by e-mail that viewers reported something or wrote comments (reports every 15 minutes, comments
 * every hour, one mail for the whole window; no mail for a quiet one). Run by the minute cron. One durable job per
 * window: overlapping ticks cannot send it twice and a failed mail is retried.
 */

type Db = PrismaClient;
type Window = { from: Date; to: Date };

async function countWindow(db: Db, topic: DigestTopic, w: Window): Promise<DigestCounts> {
  const createdAt = { gte: w.from, lt: w.to };
  if (topic === "comments") {
    const [comments, held] = await Promise.all([
      db.comment.count({ where: { createdAt, status: { not: "DELETED" }, author: { role: { not: "ADMIN" } } } }),
      db.comment.count({ where: { createdAt, status: "HELD_FOR_REVIEW", author: { role: { not: "ADMIN" } } } }),
    ]);
    return { commentReports: 0, contentReports: 0, comments, held };
  }
  const [commentReports, contentReports] = await Promise.all([
    db.commentReport.count({ where: { createdAt } }),
    db.contentReport.count({ where: { createdAt } }),
  ]);
  return { commentReports, contentReports, comments: 0, held: 0 };
}

const total = (c: DigestCounts) => c.commentReports + c.contentReports + c.comments;

export type ModerationDigestDeps = {
  db?: Db;
  now?: () => Date;
  store?: DurableJobStore<Prisma.TransactionClient>;
  send?: typeof sendOperatorEmail;
  recipient?: () => string | null;
};

export async function runModerationDigest(deps: ModerationDigestDeps = {}): Promise<RunJobsResult> {
  const db = deps.db ?? prisma;
  const store = deps.store ?? new DurableJobRepository(db);
  const send = deps.send ?? sendOperatorEmail;
  const recipient = deps.recipient ?? newUserNotificationRecipient;
  const now = (deps.now ?? (() => new Date()))();

  if (recipient()) {
    for (const { topic, from, to, key } of digestWindows(now)) {
      if (total(await countWindow(db, topic, { from, to })) > 0) {
        await store.enqueue({ kind: "MODERATION_DIGEST", dedupeKey: key, payload: { topic, from: from.toISOString(), to: to.toISOString() } });
      }
    }
  }

  const handler: JobHandler<Prisma.TransactionClient> = async ({ job }) => {
    const window = parseDigestWindow(job.payload);
    const to = recipient();
    if (!window || !to) return "done";
    const counts = await countWindow(db, window.topic, window);
    if (total(counts) === 0) return "done"; // withdrawn or deleted in the meantime
    const { subject, html } = buildModerationDigestEmail(counts);
    const res = await send({ to, subject, html, kind: "admin-moderation-digest", idempotencyKey: `moderation-digest-${job.dedupeKey}` });
    if (!res.ok) throw new Error(res.error ?? "moderation digest mail failed");
    return "done";
  };
  return runDurableJobs<Prisma.TransactionClient>({ store, handlers: { MODERATION_DIGEST: handler }, maxJobs: 5 });
}
