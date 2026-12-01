# SERWEREK.md: historia (archiwum)

Fragmenty wyjęte z [`../SERWEREK.md`](../SERWEREK.md) 2026-12-02, żeby runbook opisywał tylko stan obecny. To zapis
historyczny: wartości i daty nie są aktualne. Bieżący stan: [`../SERWEREK.md`](../SERWEREK.md), [`../START.md`](../START.md).

## Kopie zapasowe: stan z 2026-10-05 (dawny §9)

Stan 2026-10-05: ostatnie przebiegi: nocny z timera (02:30:26) i ręczny przed wdrożeniem (09:10:55), oba `fail=0`, 5 plików zaszyfrowanych i zweryfikowanych w R2. Wcześniejszy ręczny przebieg 2026-10-04 17:24.

Test odtworzenia, wynik z 2026-10-04: OK, 36 kont, 4 filmy, 61/61 migracji, 4 s. Odszyfrowanie kopii z R2 kluczem właściciela sprawdzono ręcznie 2026-10-04.

## Instalacja kopii co godzinę (K32, 2026-11-30)

Wykonane na serwerze 2026-11-30; zostawione do odtworzenia na nowym serwerze.

- **Instalacja (po scaleniu, root):** `install -m 755 scripts/serwerek/{backup-hourly,restore-drill,health}.sh /opt/serwerek/scripts/`; `install -m 644 deploy/serwerek/systemd/serwerek-backup-hourly.{service,timer} /etc/systemd/system/`; `install -m 644 deploy/serwerek/systemd/serwerek-backup-hourly.logrotate /etc/logrotate.d/serwerek-backup-hourly`; `systemctl daemon-reload && systemctl enable --now serwerek-backup-hourly.timer`; pierwszy przebieg: `systemctl start serwerek-backup-hourly.service`.

## Zdrowie: wynik z 2026-10-05 (dawny §10)

Wynik 2026-10-05 10:05: `OK disk=50% ram_avail=1510MB swap=1529MB load=0.49`. W `alerts.log` od 2026-10-04: dysk > 80% (przed przycięciem cache Dockera), osiem razy `swap-over-2gb`, raz `container-down-polutek-collector-1` (kolektor nie był jeszcze włączony).

## Timer `premiere-notifications`: instalacja (2026-10-19)

**Timer `polutek-cron-premiere-notifications`** (plik `deploy/serwerek/systemd/polutek-cron-premiere-notifications.timer`; usługa to wspólny szablon `polutek-cron@.service`, który wywołuje `cron-runner.sh premiere-notifications` z `CRON_SECRET` z `/etc/serwerek/cron.env`):

```ini
[Unit]
Description=polutek cron premiere-notifications, every minute (tells followers a scheduled premiere has started; idle when nothing is due)

[Timer]
OnCalendar=*-*-* *:*:00 UTC
Persistent=false
AccuracySec=5s
Unit=polutek-cron@premiere-notifications.service

[Install]
WantedBy=timers.target
```

Instalacja po wdrożeniu aplikacji z migracją `20261019120000_video_premiere_notified_at`: `install -m 644 deploy/serwerek/systemd/polutek-cron-premiere-notifications.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now polutek-cron-premiere-notifications.timer`.

## pg_stat_statements: próba z 2026-10-05 (dawny §14)

Skrypt `scripts/serwerek/pg-stat-statements-enable.sh` włącza `pg_stat_statements` (wymaga restartu `db`): pomija, gdy ktoś ogląda stronę albo trwa kodowanie, robi zrzut przed restartem,
dopisuje linię `command` do compose na serwerze (kopia pliku zostaje), odtwarza `db`, wykonuje `CREATE EXTENSION`, sprawdza `/api/health` i zapisuje `ai-log`. Jest idempotentny.
Stan 2026-10-05: zadanie zaplanowane na 03:05 uruchomiło się i **pominęło** restart („traffic in the window”, wpis w `ai-log` i `/var/log/serwerek/pg-stat-statements.log`); transient timer już nie istnieje. `pg_stat_statements` nadal NIE jest włączone, a compose na serwerze różni się od repo właśnie linią `command`. Uruchom skrypt ręcznie w spokojnym oknie i za zgodą właściciela (albo zaplanuj: `systemd-run --on-calendar='<data godzina>' --unit=pp-pgss-once /opt/serwerek/scripts/pg-stat-statements-enable.sh`).

## Mapa starych numerów sekcji

Starsze dokumenty i komentarze w kodzie odwołują się do dawnych numerów. Ich odpowiedniki:

| Dawny numer | Temat | Gdzie teraz (rozdziały `../SERWEREK.md` albo inny dokument) |
|---|---|---|
| §1-§3 | opis, dostęp, parametry | rozdziały 1-3 |
| §4 | co zainstalowane, tabela ingress | rozdziały 3, 5, 6 |
| §5 | układ katalogów | rozdział 4 |
| §6 | zasady dla agentów, `ai-log` | rozdział 12 |
| §7 | sprawdzenie zdrowia | rozdział 10 |
| §8 | backupy | rozdział 9 |
| §9 | dodawanie hostname za Tunnel i Access | rozdział 6, „Jak dodać hostname” |
| §10 | otwieranie portu | rozdział 6, „Porty i zapory” |
| §11-§13 | plan, sugestie, TODO | `../STATUS.md` (sekcje „Najbliższe kroki”, „Hetzner”, „Operacje”) |
| §14 | test wdrożenia i pomiary | `../BENCHMARK-2026-10-01.md` |
| §15 | obraz, deploy, crony, IP klienta | rozdziały 7, 8 |
| §16 | produkcja na serwerku | rozdziały 1, 4, 5, 7 |
| §17 | logowanie Better Auth | `../../architecture/auth-better-auth.md` |
| §18 | własny HLS | `../HLS-SELF-HOSTED.md`, `../../architecture/self-hosted-hls.md` |
| §19 | worker wideo `encoder` | rozdział 5, `../VIDEO-PIPELINE.md` |
| §20 | PP Support | rozdział 5, `../SUPPORT-CENTER.md` |
| §21 | sprzątanie po dostawcach wideo | wykonane w kodzie; pozostałości na serwerze w rozdziale 15 |
| §22 | telemetria | rozdział 13 |
| §23 | kopie, test odtworzenia, alerty, `pg_stat_statements` | rozdziały 9, 10, 14 |
| §24 | obrazy z GHCR | rozdział 7, „Obrazy z GHCR (nieużywane)” |
| §25 | strażnik `pp-watchdog` | rozdział 10 |

Rozdziały 1-17 są w [`../SERWEREK.md`](../SERWEREK.md); stare „§11-§13” odpowiadają dziś [`../STATUS.md`](../STATUS.md).
