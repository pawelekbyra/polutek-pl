# Runbook awarii: co robić, gdy coś nie działa

Krótka ściąga dla agenta na dyżurze. Szczegóły są w dokumentach, do których prowadzą linki. Bez sekretów. Skrót całej obsługi (dostęp, wydanie, kopie): [`START.md`](START.md).

## Zasady na czas awarii

1. **Najpierw odczyty, potem działanie.** Diagnoza (logi, `docker ps`, `curl`, `systemctl`) jest zawsze dozwolona. Każde działanie zmieniające produkcję (restart, baza, DNS, Access, tunel, Stripe, cofnięcie cudzego wydania) wymaga **wyraźnej zgody właściciela w czacie** ([`../../CLAUDE.md`](../../CLAUDE.md) §0). Wyjątki: skrypty `release-deploy.sh`/`deploy.sh` cofają się same przy nieudanym health, a **agent cofa własne wydanie bez pytania** (`release-deploy.sh --rollback`), gdy weryfikacja po tym wydaniu się nie powiodła; potem `ai-log` i informacja dla właściciela ([`RELEASE-PROCESS.md`](RELEASE-PROCESS.md), „Jak cofnąć”). Przywrócenie bazy ze zrzutu zawsze za zgodą.
2. Nic destrukcyjnego bez kopii: przed zmianą bazy `/opt/serwerek/scripts/backup.sh` (sprawdź `fail=0`), przed edycją pliku `cp -a plik plik.bak-<data>`.
3. Każda zmiana na serwerze: `AI_AGENT=<nazwa> ai-log "co i dlaczego"`.
4. Po awarii: krótki wpis w [`STATUS.md`](STATUS.md) (co się stało, co zostało otwarte), bez raportów sesji w repo.

## Skąd wiadomo, że jest awaria

- E-mail od `health.sh` (co 5 min na serwerze: dysk, RAM, swap, usługi, kontenery, `/api/health`, Polutek Support, nieudane timery, wiek kopii) albo od `pp-watchdog` (Worker z zewnątrz: strona, wideo, support, heartbeat serwera): [`SERWEREK.md`](SERWEREK.md) §10.
- Panel administratora: System (stan hosta, kopie, wyniki zadań).
- Odprawa „co słychać?” ([`DAILY-BRIEFING.md`](DAILY-BRIEFING.md)).

## Pierwsze 5 minut (tylko odczyty)

```bash
ssh serwerek
cd /opt/serwerek/apps/polutek && docker compose ps            # który kontener nie żyje / unhealthy
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/health
curl -s -o /dev/null -w "%{http_code}\n" https://www.pawelperfect.com/api/health
docker compose logs --tail 100 app                             # błędy aplikacji
tail -n 50 /var/log/serwerek/alerts.log /var/log/serwerek/health.log
systemctl --failed; df -h /; free -m
tail -n 20 /var/log/serwerek/changes.log                       # kto i co ostatnio zmieniał
```

## Sytuacje

| Objaw | Prawdopodobna przyczyna | Co zrobić (zmiany tylko za zgodą) |
|---|---|---|
| Strona nie działa po wydaniu | nowy obraz nie przechodzi health | skrypt sam wraca do ostatniego zdrowego obrazu; jeśli nie, a to Twoje wydanie: `release-deploy.sh --rollback` bez pytania ([`RELEASE-PROCESS.md`](RELEASE-PROCESS.md) „Jak cofnąć”), tryb awaryjny `./deploy.sh x --rollback` ([`SERWEREK.md`](SERWEREK.md) §7) |
| Stary obraz pada po rollbacku | migracja niszcząca usunęła kolumny | przywrócenie zrzutu `pre-deploy-<tag>-*.sql.gz` (decyduje właściciel: tracone są dane z okna wdrożenia), [`../architecture/db-cleanup-2026-10-05.md`](../architecture/db-cleanup-2026-10-05.md) |
| `SITE DOWN` w logu wydania | żaden obraz nie wstał | `./deploy.sh <tag>` z `src/` znanego dobrego commita; sprawdź bazę (`docker compose logs db`) |
| `www` 502/530 z Cloudflare, lokalnie 200 | tunel | `systemctl status cloudflared-serwerek`, `journalctl -u cloudflared-serwerek -n 50`; restart usługi za zgodą |
| Baza nie startuje / błędy schematu | dysk, pamięć, uszkodzenie | `docker compose logs db`, `df -h`; odtworzenie: [`SERWEREK.md`](SERWEREK.md) §9, [`../../deploy/serwerek/RESTORE.md`](../../deploy/serwerek/RESTORE.md) (najpierw `restore-drill.sh` na kopii) |
| Logowanie nie działa | awaria odczytu sesji | z założenia (DP06) widzowie oglądają dalej do 10 min, płatności i admin odpowiadają 503 `AUTH_UNAVAILABLE`; sprawdź bazę i Redis (`polutek-redis-1`, `polutek-srh-1`) |
| Wideo nie gra, strona działa | Worker `hls-edge`, limit Workers Free (100 tys. żądań/dobę), R2 | `curl -sI https://video.pawelperfect.com/` (404 = Worker żyje), panel Cloudflare; Workers Paid tylko za zgodą (koszt) |
| Nowe filmy się nie kodują | kontener `encoder` | `docker compose logs --tail 100 encoder`, kolejka `VideoEncodeJob`; [`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) |
| Płatności nie przechodzą / brak dostępu po zapłacie | webhook Stripe | `StripeEvent` w bazie, logi `app`; cron `stripe-reconciliation` (co 15 min) uzgadnia; nic ręcznie poza `fulfillPayment()` ([`../architecture/payments-and-tips.md`](../architecture/payments-and-tips.md)) |
| Alarm `backup-hourly-stale` / `backup-failed` | R2, dysk, kontener bazy | `cat /var/lib/serwerek/backup-hourly-last`, `/var/log/serwerek/backup-hourly.log`; ręcznie `systemctl start serwerek-backup-hourly.service` ([`SERWEREK.md`](SERWEREK.md) §9) |
| Dysk > 80% | obrazy, cache budowania, logi | `docker image prune`, `docker builder prune` (za zgodą), stare `deploy-*.log` |
| Timer `polutek-cron@*` failed | trasa cron zwróciła błąd | `journalctl -u 'polutek-cron@<nazwa>' -n 20`; crony kasujące (`sweep-routeless-assets`, `purge-expired-deletions`) działają na żywo; awaryjny powrót do dryRun: [`CRON-DRYRUN-TO-LIVE.md`](CRON-DRYRUN-TO-LIVE.md) |
| Maszyna budująca wydanie została | przerwana budowa | `deploy/release/release-gc.sh --list`, potem `--all` (usuwa tylko zasoby `polutek-rb-*`) |
| Cały serwer stracony | awaria Hetzner | [`SNAPSHOT-RESTORE.md`](SNAPSHOT-RESTORE.md) albo od zera z kopii R2: [`WAKE-UP.md`](WAKE-UP.md) (kopie w R2 żyją 30 dni; klucz prywatny `age`: na serwerze w `/root/.ai-secrets/age/` i w dwóch kopiach na komputerze właściciela, [`../../deploy/serwerek/RESTORE.md`](../../deploy/serwerek/RESTORE.md)) |
| Wyciek sekretu | sekret w repo, logu, czacie | natychmiast powiadom właściciela; rotacja wg dokumentu usługi (np. `BETTER_AUTH_SECRET`: [`../architecture/auth-better-auth.md`](../architecture/auth-better-auth.md)); nie usuwaj historii git bez decyzji |

## Po awarii

- Sprawdź: `docker compose ps`, oba `curl` health, `release-deploy.sh --sync-env` po ręcznym `deploy.sh` (zgodny `.env`).
- Wpis w `ai-log` i krótka notatka w `STATUS.md`; trwałe wnioski do właściwego dokumentu.
