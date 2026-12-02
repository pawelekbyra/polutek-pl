# K26: usunięcie konta właściciela kanału (DP02), wdrożenie i cofnięcie

Zachowanie: `CLAUDE.md` §4.33. Decyzja: `DECYZJE-PRODUKTOWE.md` DP02 (30 dni karencji, potem kasowanie).

## Co wchodzi
- Migracja addytywna `20261130120000_owner_account_deletion_grace`: `User.deletionRequestedAt`, `User.deletionScheduledAt`,
  `Creator.ownerDeletionSnapshot` (JSONB), `Creator.purgedAt`. Bez domyślnych wartości, bez backfillu, bez indeksów.
- `DELETE /api/user/account` dla właściciela kanału planuje usunięcie (kanał ukryty od razu, e-mail z datą), logowanie przed datą
  przywraca konto i kanał. Konta bez kanału: bez zmian (od razu).
- Trasa `GET /api/cron/purge-expired-deletions` (`?dryRun=1` tylko liczy). **Timer nie jest instalowany razem z wydaniem.**

## Próba migracji na kopii bazy (2026-11-30)
Kopia: najnowsza kopia godzinowa (`hourly-pg-polutek-db-1-20261130-151732.sql.gz`, 4,3 MB), osobny kontener `postgres:17-alpine`
(127.0.0.1, tmpfs 1 GB, 1 CPU / 1 GB, losowe hasło w pliku 600), import 5,7 s, 0 błędów. Produkcji nie dotykano.

| Test | Wynik |
|---|---|
| Kopia: ostatnia migracja `20261106190000_moderation_decision_fencing`, nowa „not yet applied” | PASS |
| SQL w jednej transakcji z `\timing`: ALTER „User” 5,0 ms, ALTER „Creator” 1,5 ms | PASS |
| Blokady: `AccessExclusiveLock` na „User” i „Creator” tylko na czas transakcji (ok. 10 ms) | PASS (jak przy K24) |
| `prisma migrate deploy` (jak migrator wydania): zastosowana, 3,4 s ściennie | PASS |
| Kolumny: 4 nowe, nullable, bez defaultu, typy timestamp(3) / jsonb | PASS |
| Ponowne uruchomienie SQL: tylko NOTICE „already exists, skipping” | PASS (idempotentna) |
| Liczności przed/po (User 37, Creator 1, Video 5, Payment 167, AuditLog 1072, DurableJob 0) | bez zmian |
| Kandydaci do kasowania wg reguł crona (SQL): kanały 0, konta 0 | PASS |
| Prawdziwy use case na kopii: `dryRun` 0/0, przebieg na żywo 0/0, liczności bez zmian | PASS |
| Cofnięcie (SQL niżej) i ponowne `migrate deploy`: „Database schema is up to date” | PASS |

Ryzyko wdrożenia: tylko długa transakcja trzymająca „User” lub „Creator” (ALTER czeka w kolejce i blokuje inne zapytania). Przed
oknem sprawdzić `pg_stat_activity` jak w `MODERATION-EXPORT-ROLLOUT.md` §2.

## Cofnięcie
Kod: rollback wydania (`release-deploy.sh --rollback`). Kolumny mogą zostać (stary kod ich nie czyta). Gdyby trzeba było je usunąć:
```sql
BEGIN;
ALTER TABLE "User" DROP COLUMN IF EXISTS "deletionRequestedAt", DROP COLUMN IF EXISTS "deletionScheduledAt";
ALTER TABLE "Creator" DROP COLUMN IF EXISTS "ownerDeletionSnapshot", DROP COLUMN IF EXISTS "purgedAt";
DELETE FROM _prisma_migrations WHERE migration_name = '20261130120000_owner_account_deletion_grace';
COMMIT;
```
Uwaga: po DROP konta z zaplanowanym usunięciem tracą datę (zostają aktywne, kanały ukryte bez snapshotu). Przed DROP sprawdzić
`SELECT count(*) FROM "User" WHERE "deletionScheduledAt" IS NOT NULL` (oczekiwane 0).

## Instalacja timera (wykonane: timer od 2026-12-01 w dryRun, na żywo od 2026-12-02, zob. [`CRON-DRYRUN-TO-LIVE.md`](CRON-DRYRUN-TO-LIVE.md))
1. `curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:<port>/api/cron/purge-expired-deletions?dryRun=1`
   i sprawdzenie liczby kandydatów (identyfikatory kanałów w `channels.ids`).
2. `cp deploy/serwerek/systemd/polutek-cron-purge-expired-deletions.timer /etc/systemd/system/ && systemctl daemon-reload &&
   systemctl enable --now polutek-cron-purge-expired-deletions.timer`.

## Otwarte
- Polityka prywatności mówi „dane konta trzymamy do jego usunięcia”; 30 dni karencji właściciela kanału trzeba dopisać przy
  najbliższej zmianie tekstów prawnych (prawnik, podniesienie `LEGAL_DOCUMENTS_VERSION`). Dziś kanały zakłada się tylko na zaproszenie.
- Usunięcie konta przez admina jest natychmiastowe (anonimizacja), a jego kanały idą przez 30 dni ukrycia i kasowanie; takiego
  kanału nie da się przywrócić (właściciel nie ma już konta).
- Filmy z zamówieniami lub uprawnieniami (sprzedaż jest wyłączona) nie są kasowane, tylko liczone (`videosRetained`).
