/** Pure part of the owner's moderation mail: the time windows and the text. */

export type DigestTopic = "reports" | "comments";
export type DigestCounts = { commentReports: number; contentReports: number; comments: number; held: number };

const MINUTE = 60_000;
/** A report asks for a quick answer; comments may come often, so they are gathered for an hour. */
const WINDOW_MS: Record<DigestTopic, number> = { reports: 15 * MINUTE, comments: 60 * MINUTE };
/** How many finished windows a tick looks back at, so a restart or a short outage loses nothing. */
const LOOKBACK: Record<DigestTopic, number> = { reports: 4, comments: 2 };

export type DigestWindow = { topic: DigestTopic; from: Date; to: Date; key: string };

export function digestWindows(now: Date): DigestWindow[] {
  return (["reports", "comments"] as const).flatMap((topic) => {
    const size = WINDOW_MS[topic];
    const end = Math.floor(now.getTime() / size) * size;
    return Array.from({ length: LOOKBACK[topic] }, (_, i) => {
      const to = new Date(end - i * size);
      const from = new Date(to.getTime() - size);
      return { topic, from, to, key: `${topic}:${from.toISOString()}` };
    });
  });
}

export function parseDigestWindow(payload: unknown): { topic: DigestTopic; from: Date; to: Date } | null {
  const p = payload as { topic?: unknown; from?: unknown; to?: unknown } | null;
  if (p?.topic !== "reports" && p?.topic !== "comments") return null;
  const from = new Date(String(p.from));
  const to = new Date(String(p.to));
  return Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) ? null : { topic: p.topic, from, to };
}

/** Counts only: what was written and who reported it stays in the panel. */
export function buildModerationDigestEmail(c: DigestCounts): { subject: string; html: string } {
  const lines: string[] = [];
  if (c.contentReports) lines.push(`Zgłoszenia filmów i kanałów: <strong>${c.contentReports}</strong> (panel: Kanały, zakładka Zgłoszenia)`);
  if (c.commentReports) lines.push(`Zgłoszenia komentarzy: <strong>${c.commentReports}</strong> (panel: Społeczność)`);
  if (c.comments) lines.push(`Nowe komentarze: <strong>${c.comments}</strong>${c.held ? `, w tym czekające na zatwierdzenie: <strong>${c.held}</strong>` : ""} (panel: Społeczność)`);
  const reports = c.contentReports + c.commentReports;
  return {
    subject: reports ? `Zgłoszenia od widzów: ${reports}` : `Nowe komentarze: ${c.comments}`,
    html: `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`,
  };
}
