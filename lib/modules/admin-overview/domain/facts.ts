/**
 * Static facts the panel cannot measure yet (phase 1): the scheduled jobs as defined in the repo,
 * domains and monthly costs as documented. Each list says where it comes from and as of when.
 * When the phase-0 collector starts writing `job_run`, RDAP and cost snapshots, these become defaults
 * for rows without data instead of the only source. Update together with deploy/serwerek/systemd/*.timer,
 * SERWEREK.md (chapters 5-8) and STATUS.md.
 */
import type { CostFactDto, DomainFactDto } from "./types";

export const FACTS_AS_OF = "2026-10-04";

export type ScheduledJob = { name: string; kind: "timer" | "cron"; schedule: string; purpose: string };

/** 13 timers from deploy/serwerek/systemd + backup.sh and health.sh from the server crontab (SERWEREK.md chapter 8). */
export const SCHEDULED_JOBS: ScheduledJob[] = [
  { name: "send-broadcasts", kind: "timer", schedule: "co minutę", purpose: "wysyła kolejkę rozsyłek e-mail" },
  { name: "stripe-reconciliation", kind: "timer", schedule: "co 15 min", purpose: "dopina wpłaty potwierdzone w Stripe, zamyka porzucone" },
  { name: "prune-unverified-accounts", kind: "timer", schedule: "codziennie 03:30 UTC", purpose: "usuwa niezweryfikowane konta starsze niż 7 dni" },
  { name: "prune-expired-auth", kind: "timer", schedule: "codziennie 03:45 UTC", purpose: "usuwa wygasłe sesje i tokeny z linków" },
  { name: "retention", kind: "timer", schedule: "codziennie 04:15 UTC", purpose: "czyści IP i dane przeglądarki starsze niż 90 dni" },
  { name: "abandon-stale-originals", kind: "timer", schedule: "codziennie 04:30 UTC", purpose: "porzuca niedokończone wgrywania oryginałów" },
  { name: "sweep-routeless-assets", kind: "timer", schedule: "codziennie 04:45 UTC", purpose: "oddaje do sprzątania wyniki kodowania HLS bez trasy odtwarzania (starsze niż 7 dni)" },
  { name: "prune-playback-sessions", kind: "timer", schedule: "codziennie 05:00 UTC", purpose: "usuwa sesje odtwarzania bez obejrzenia (30 dni)" },
  { name: "purge-deleted-comments", kind: "timer", schedule: "codziennie 05:15 UTC", purpose: "kasuje treść komentarzy usuniętych przez autorów" },
  { name: "sync-public-thumbnails", kind: "timer", schedule: "codziennie 06:00 UTC", purpose: "synchronizuje publiczne miniatury w R2" },
  { name: "subscriber-snapshots", kind: "timer", schedule: "codziennie 23:50 UTC", purpose: "zapisuje dzienną liczbę subskrybentów kanałów (wykres w Statystykach Studia)" },
  { name: "premiere-notifications", kind: "timer", schedule: "co minutę", purpose: "powiadamia obserwujących, gdy rusza zaplanowana premiera" },
  { name: "purge-expired-deletions", kind: "timer", schedule: "codziennie 05:30 UTC", purpose: "kasuje kanały i konta po 30 dniach od zlecenia usunięcia" },
  { name: "backup.sh", kind: "cron", schedule: "codziennie 02:30 (czas serwera)", purpose: "pg_dump wszystkich baz + konfiguracja, kopia w R2" },
  { name: "health.sh", kind: "cron", schedule: "co 5 min", purpose: "dysk, RAM, swap, usługi; alert e-mailem" },
];

export const DOMAIN_FACTS: DomainFactDto[] = [
  { name: "pawelperfect.com", kind: "domena (główna)", state: "ok", note: "strona, panel, wideo i poczta", source: "STATUS.md" },
  {
    name: "pawelperfect.pl",
    kind: "domena (porzucona)",
    state: "ok",
    note: "wygasła 3 paź 2026; decyzja właściciela z 7 paź 2026: nie odnawiamy; nic od niej nie zależy",
    source: "STATUS.md",
  },
  { name: "*.pawelperfect.com", kind: "certyfikat", state: "ok", note: "Cloudflare Universal SSL, odnawiany automatycznie", source: "Cloudflare" },
];

export const COST_FACTS: CostFactDto[] = [
  { item: "Serwer Hetzner CX33", monthly: "do odczytu w konsoli Hetzner", note: "stała; całość w limicie 50 € miesięcznie" },
  { item: "Cloudflare (Tunnel, Access, Workers, R2 do 10 GB)", monthly: "0 €", note: "plany darmowe; Workers Paid tylko za zgodą właściciela" },
  { item: "Resend (Free)", monthly: "0 €", note: "100 e-maili dziennie, 3000 miesięcznie" },
  { item: "Stripe", monthly: "prowizja od wpłat", note: "bez opłaty stałej" },
  { item: "Panel administratora", monthly: "0 €", note: "kontener na tym samym serwerze, limit 384 MB RAM" },
];
