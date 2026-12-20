# Crony `sweep-routeless-assets` i `purge-expired-deletions`: z dryRun na realne usuwanie

**Stan: wykonane 2026-12-02** (zgoda właściciela w czacie). Oba timery działają na serwerku **na żywo**: `polutek-cron-sweep-routeless-assets` (04:45 UTC)
i `polutek-cron-purge-expired-deletions` (05:30 UTC) kasują i kolejkują naprawdę (purge kasuje **bezpowrotnie**, CLAUDE.md §4.33).
Drop-iny `polutek-cron@<nazwa>.service.d/dryrun.conf` usunięto na serwerze (`daemon-reload`, po jednym przebiegu na żywo, HTTP 200)
i z repo; wydanie ich nie odtworzy (żaden skrypt instalacyjny ich nie kopiował, a ręczna instalacja jednostek `install -m 644 deploy/serwerek/systemd/*` ich już nie widzi).

Do dziś zostaje w użyciu `CRON_QUERY` w `scripts/serwerek/cron-runner.sh` (zmienna z drop-inu, tylko do powrotu do dryRun niżej).
Przy przebiegu na żywo nie ma `CRON_QUERY`, więc odpowiedź JSON **nie trafia już do dziennika** (zostaje wiersz `HTTP 200`
i wpis `cron:<nazwa>` w `telemetry.job_run`); liczby kandydatów zobaczysz tylko w dryRunie.

## Sprawdzenie stanu (tylko odczyty)
```sh
for n in sweep-routeless-assets purge-expired-deletions; do
  systemctl show polutek-cron@$n.service -p Environment      # ma nie zawierać CRON_QUERY
  ls -d /etc/systemd/system/polutek-cron@$n.service.d 2>&1   # ma zgłosić brak katalogu
  journalctl -u polutek-cron@$n.service -n 5 --no-pager -o cat
done
```

## Powrót do dryRun (awaryjny)
Gdy trzeba natychmiast wstrzymać kasowanie (podejrzane wyniki, błąd w kodzie), a nie wiadomo jeszcze, co dalej. Pliku w repo już nie ma,
więc drop-in zakłada się z treści niżej (każdy cron osobno; najszybciej: `systemctl stop polutek-cron-<nazwa>.timer`, to wstrzymuje przebiegi w ogóle).
```sh
n=purge-expired-deletions            # albo: sweep-routeless-assets
install -d -m 755 /etc/systemd/system/polutek-cron@$n.service.d
printf '[Service]\nEnvironment=CRON_QUERY=dryRun=1\n' > /etc/systemd/system/polutek-cron@$n.service.d/dryrun.conf
systemctl daemon-reload
systemctl show polutek-cron@$n.service -p Environment      # ma zawierać CRON_QUERY=dryRun=1
```
Powrót na żywo: `rm -r /etc/systemd/system/polutek-cron@$n.service.d && systemctl daemon-reload` (po zgodzie właściciela, bo kasuje).
Drop-in jest tylko na serwerze (nie w repo): pierwsze wydanie ani `install` go nie usuną, ale odtworzenie serwera od zera ([`WAKE-UP.md`](WAKE-UP.md) rozdz. 7) przywróci timery **na żywo**.

Uwaga: dryRun działa tylko z `cron-runner.sh` obsługującym `CRON_QUERY`. Starszy runner zignorowałby zmienną i **uruchomił cron na żywo**, więc nie cofać skryptu bez usunięcia drop-inów.

## Jak to przeszło (zapis, 2026-12-02)
Przed przejściem: przejrzane wyniki przebiegów dryRun (kandydaci to znane, świadomie usunięte kanały i konta albo zero), świeża kopia bazy (`serwerek-backup-hourly`),
`systemctl --failed` bez `polutek-cron@*`. Każdy cron osobno (najpierw sweep): usunięcie drop-inu, `daemon-reload`, `systemctl show ... -p Environment` bez `CRON_QUERY`,
jeden przebieg na żywo (`systemctl start polutek-cron@<nazwa>.service`), odpowiedź HTTP 200.

## Retencja zdarzeń odtwarzania (`prune-playback-sessions`, od audytu kosztów 2026-12-20)
Ten cron kasuje też `VideoPlaybackEvent` starsze niż 90 dni (partiami po 5 000, do 40 partii na przebieg, od najstarszych, po indeksie `createdAt`).
**Domyślnie to dryRun**: bez parametrów tylko liczy i zapisuje do logu aplikacji `wouldDelete`; odpowiedź JSON ma `events.dryRun: true`.
Odwrotnie niż `purge-expired-deletions`: tu kasowanie wymaga **jawnego włączenia** `?apply=1`; `?dryRun=1` zawsze wygrywa.
```sh
# 1. Zobacz, ile by skasował (tylko odczyt)
curl -s -H "Authorization: Bearer $CRON_SECRET" "http://127.0.0.1:3000/api/cron/prune-playback-sessions"   # events.matched
# 2. Po zgodzie właściciela i świeżej kopii bazy: włączenie kasowania
install -d -m 755 /etc/systemd/system/polutek-cron@prune-playback-sessions.service.d
printf '[Service]\nEnvironment=CRON_QUERY=apply=1\n' > /etc/systemd/system/polutek-cron@prune-playback-sessions.service.d/apply.conf
systemctl daemon-reload && systemctl start polutek-cron@prune-playback-sessions.service
# Wyłączenie: rm -r /etc/systemd/system/polutek-cron@prune-playback-sessions.service.d && systemctl daemon-reload
```
Po pierwszym kasowaniu miejsce wróci do systemu dopiero po `VACUUM` (zwykły autovacuum zwalnia je do ponownego użycia w tabeli, nie zmniejsza pliku).
