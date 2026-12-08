/**
 * How long the own, cookie-free statistics are kept (docs/architecture/admin-telemetry.md). Stated in
 * the Privacy Policy (LegalDocs.tsx renders these constants) and enforced by pp-collector, which passes
 * them to telemetry.apply_retention(). Dependency-free on purpose: the legal documents import it.
 */
export const TELEMETRY_RAW_RETENTION_DAYS = 90;
export const TELEMETRY_AGGREGATE_RETENTION_MONTHS = 25;
/**
 * telemetry.job_run (one row per run of every periodic job: crons, rollups, health, backups, deploys) is
 * operational, not visitor data. The SQL function's own default was 400 days, which let the table grow by
 * ~3,000 rows a day; 90 days matches the raw statistics. Long-term deploy history lives in the release
 * ledger (/opt/serwerek/releases/ledger.jsonl), not here.
 */
export const TELEMETRY_JOB_RUN_RETENTION_DAYS = 90;
