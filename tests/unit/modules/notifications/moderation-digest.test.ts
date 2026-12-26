import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { runModerationDigest } from "@/lib/modules/notifications/application/moderation-digest.use-case";
import { buildModerationDigestEmail, digestWindows } from "@/lib/modules/notifications/domain/moderation-digest";

const NOW = new Date("2027-01-02T10:07:00Z");

function setup(counts: { comments?: number; commentReports?: number; contentReports?: number }) {
  const inLast = (w: { where: { createdAt: { lt: Date } } }, n = 0) => (w.where.createdAt.lt.toISOString() === "2027-01-02T10:00:00.000Z" ? n : 0);
  const db = {
    comment: { count: vi.fn(async (w) => (w.where.status === "HELD_FOR_REVIEW" ? 0 : inLast(w, counts.comments))) },
    commentReport: { count: vi.fn(async (w) => inLast(w, counts.commentReports)) },
    contentReport: { count: vi.fn(async (w) => inLast(w, counts.contentReports)) },
  };
  const jobs = new Map<string, { payload: unknown; done: boolean }>();
  const store = {
    enqueue: vi.fn(async (i: { dedupeKey: string; payload: unknown }) => { if (!jobs.has(i.dedupeKey)) jobs.set(i.dedupeKey, { payload: i.payload, done: false }); }),
    claimNext: vi.fn(async (_k: string[], _l: number, token: string) => {
      const next = [...jobs].find(([, j]) => !j.done);
      return next ? { id: next[0], kind: "MODERATION_DIGEST", dedupeKey: next[0], payload: next[1].payload, cursor: null, attempts: 0, token } : null;
    }),
    checkpoint: vi.fn(async () => true),
    complete: vi.fn(async (job: { dedupeKey: string }) => { jobs.get(job.dedupeKey)!.done = true; return true; }),
    release: vi.fn(async (job: { dedupeKey: string }) => { jobs.get(job.dedupeKey)!.done = true; return true; }),
  };
  const send = vi.fn(async (_m: { to: string; subject: string; html: string }): Promise<{ ok: boolean; error?: string }> => ({ ok: true }));
  const run = (recipient: string | null = "owner@example.com") => runModerationDigest({ db: db as never, store: store as never, send: send as never, now: () => NOW, recipient: () => recipient });
  return { run, send, store };
}

describe("moderation digest", () => {
  it("sends nothing for a quiet window", async () => {
    const t = setup({});
    await t.run();
    expect(t.send).not.toHaveBeenCalled();
  });

  it("mails reports and comments once, however often the cron runs", async () => {
    const t = setup({ comments: 3, commentReports: 1, contentReports: 1 });
    await t.run();
    await t.run();
    expect(t.send.mock.calls.map(([m]) => m.subject).sort()).toEqual(["Nowe komentarze: 3", "Zgłoszenia od widzów: 2"]);
  });

  it("retries a mail that failed", async () => {
    const t = setup({ contentReports: 1 });
    t.send.mockResolvedValueOnce({ ok: false, error: "down" });
    await t.run();
    expect(t.store.release).toHaveBeenCalledTimes(1);
    expect(t.store.complete).not.toHaveBeenCalled();
  });

  it("does nothing when owner mails are switched off", async () => {
    const t = setup({ contentReports: 1 });
    await t.run(null);
    expect(t.store.enqueue).not.toHaveBeenCalled();
  });

  it("looks only at finished windows", () => {
    expect(digestWindows(NOW).every((w) => w.to <= NOW)).toBe(true);
    expect(new Set(digestWindows(NOW).map((w) => w.key)).size).toBe(6);
  });

  it("says where to act", () => {
    expect(buildModerationDigestEmail({ commentReports: 0, contentReports: 2, comments: 0, held: 0 }).html).toContain("zakładka Zgłoszenia");
  });
});
