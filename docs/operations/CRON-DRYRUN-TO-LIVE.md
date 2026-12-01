# Crony `sweep-routeless-assets` i `purge-expired-deletions`: z dryRun na realne usuwanie

Stan od 2026-12-01: oba timery działają na serwerku **tylko w trybie dryRun** (nic nie jest kasowane ani kolejkowane).
Tryb dryRun daje drop-in `deploy/serwerek/systemd/polutek-cron@<nazwa>.service.d/dryrun.conf` (`CRON_QUERY=dryRun=1`, obsługuje
go `scripts/serwerek/cron-runner.sh`). Timery: `polutek-cron-sweep-routeless-assets` (04:45 UTC), `polutek-cron-purge-expired-deletions` (05:30 UTC).

## Co sprawdzić przed przejściem na żywo
1. Wynik ostatnich przebiegów: `journalctl -u 'polutek-cron@<nazwa>.service' -n 20 --no-pager -o cat` (odpowiedź JSON jest w dzienniku).
   - `sweep-routeless-assets`: `found`/`keys` to wyniki kodowania do oddania do sprzątania; sprawdzić, że to na pewno osierocone zasoby.
   - `purge-expired-deletions`: `channels.ids` i `accounts.candidates` to to, co zniknie **bezpowrotnie** (CLAUDE.md §4.33); każdy kandydat ma być znanym, świadomie usuniętym kanałem/kontem.
2. Świeża kopia bazy (`serwerek-backup-hourly`, `systemctl status serwerek-backup-hourly.service`) i zgoda właściciela w czacie (kasowanie jest nieodwracalne).
3. `systemctl --failed` bez `polutek-cron@*` (health.sh i tak alarmuje o failed unit).

## Przejście (każdy cron osobno, najpierw sweep)
```sh
n=sweep-routeless-assets            # potem: purge-expired-deletions
rm -r /etc/systemd/system/polutek-cron@$n.service.d
systemctl daemon-reload
systemctl show polutek-cron@$n.service -p Environment     # ma nie zawierać CRON_QUERY
systemctl start polutek-cron@$n.service                   # jeden przebieg na żywo, pod okiem
journalctl -u polutek-cron@$n.service -n 5 --no-pager -o cat
```
Usunięcie drop-inu w repo (`git rm -r deploy/serwerek/systemd/polutek-cron@<nazwa>.service.d`) razem z aktualizacją wiersza w `SERWEREK.md`.

## Powrót do dryRun
`install -D -m 644 deploy/serwerek/systemd/polutek-cron@<nazwa>.service.d/dryrun.conf /etc/systemd/system/polutek-cron@<nazwa>.service.d/dryrun.conf && systemctl daemon-reload`.

Uwaga: dryRun działa tylko z `cron-runner.sh` obsługującym `CRON_QUERY`. Starszy runner zignorowałby zmienną i **uruchomił cron na żywo**, więc nie cofać skryptu bez usunięcia drop-inów.
