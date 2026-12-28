import { createHash } from "node:crypto";

/**
 * What the film form edits, as one short fingerprint. The conflict check compares this and not `updatedAt`:
 * views and likes move that date while the form is open.
 */
const FIELDS = [
  "title", "slug", "titleEn", "description", "descriptionEn", "tier", "status", "premiereAt", "showInSidebar", "isMainFeatured",
  "fundraisingManualPercent", "fundraisingGoalMinor", "fundraisingGoalCurrency", "fundraisingStartAt",
] as const;

export function filmFormVersion(video: object): string {
  const row = video as Record<string, unknown>;
  const values = FIELDS.map((key) => {
    const value = row[key] ?? null;
    return value instanceof Date ? value.toISOString() : value;
  });
  return createHash("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 32);
}
