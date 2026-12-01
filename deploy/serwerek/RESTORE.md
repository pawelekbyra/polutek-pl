# Odtwarzanie z kopii (serwerek)

Kopia tego pliku na serwerze: `/opt/serwerek/backups/RESTORE.md` (kopiowana ręcznie, może być starsza; obowiązuje wersja
z repo). Pełny opis kopii: `docs/operations/SERWEREK.md` §9; awarie: `docs/operations/RUNBOOK-AWARII.md`; skrót:
`docs/operations/START.md`.

## Co istnieje

| Gdzie | Co | Jak długo |
|---|---|---|
| `/opt/serwerek/backups` (serwer, root 600) | `pg-<kontener>-<ts>.sql.gz` (`pg_dumpall`), `configs-<ts>.tar.gz` (apps, docs, scripts, cron, nasze jednostki systemd; bez sekretów), `pp-support-storage-<ts>.tar.gz` | 7 dni |
| `/opt/serwerek/backups/pre-deploy-*.sql.gz` | `pg_dump` bazy aplikacji przed każdym wydaniem (`release-deploy.sh`, w trybie awaryjnym `deploy.sh`) | 10 ostatnich |
| bucket R2 `serwerek-backups` | te same pliki **zaszyfrowane `age`** (`*.age`) + `secrets-<ts>.tar.gz.age` (wszystkie pliki env, token tunelu, tokeny) | 30 dni (cykl życia od 2026-11-25); blokada bucketa 14 dni: nikt nie skasuje wcześniej |
| `/opt/serwerek/backups/hourly/hourly-pg-polutek-db-1-<ts>.sql.gz` (serwer) i `R2:serwerek-backups/hourly/*.age` | kopia **co godzinę** (`pg_dumpall`) samej bazy produkcyjnej (`backup-hourly.sh`, RPO do 1 h); ten sam format co `pg-*.sql.gz`, odtwarza się tak samo | 48 h lokalnie, 30 dni w R2 |

## Klucz prywatny `age` (stan 2026-12-02)

Kopie w R2 odszyfrowuje wyłącznie klucz prywatny `serwerek-backups.agekey`. Leży w **trzech miejscach**:

1. na serwerze: `/root/.ai-secrets/age/` (katalog 700, tylko root; agent korzysta z niego tylko do odtwarzania, nigdy go nie wypisuje ani nie kopiuje),
2. i 3. dwie kopie na komputerze właściciela.

Klucz publiczny: `AGE_RECIPIENT` w `/etc/serwerek/backup.env`. Ponieważ klucz prywatny jest też na serwerze, szyfrowanie
chroni kopie w R2 przed wyciekiem samego bucketa, ale **nie** przed przejęciem serwera. **Zalecenie:** właściciel trzyma
dodatkowo kopię **offline** w menedżerze haseł (bez niej utrata serwera i komputera naraz oznacza nieczytelne kopie).

## Odtworzenie bazy na tym serwerze

Nazwa użytkownika bazy to `POSTGRES_USER` z `/opt/serwerek/apps/polutek/db.env` (dziś `polutek`; to nazwa, nie sekret).
Odczyt bez otwierania pliku z hasłem: `docker exec polutek-db-1 printenv POSTGRES_USER`.

    U=$(docker exec polutek-db-1 printenv POSTGRES_USER)
    gunzip -c pg-polutek-db-1-<ts>.sql.gz | docker exec -i polutek-db-1 psql -U "$U" postgres

To zmiana produkcji: najpierw `/opt/serwerek/scripts/backup.sh` (świeża kopia stanu bieżącego) i zgoda właściciela.

Próba bez ryzyka (najnowszy zrzut godzinowy do tymczasowego kontenera, porównanie tabel i wierszy z żywą bazą, sprawdzenie
kopii w R2, sprzątanie): `/opt/serwerek/scripts/restore-drill.sh [plik.sql.gz]`; dobry wynik: `RESULT: PASS - ...`, kod wyjścia 0 i `ok` w
`/var/lib/serwerek/restore-drill-last`.

Cotygodniowy dowód: `serwerek-restore-test.timer` (niedziela 03:30) odtwarza najnowszy zrzut nocny do tymczasowego
kontenera; wynik w `/var/lib/serwerek/restore-test-last` i `/var/log/serwerek/restore-test.log`.

## Nowy serwer z R2

1. System, Docker, `rclone` >= 1.75 (oficjalny `.deb`, nie pakiet Ubuntu: 1.60 nie działa z R2) i `age`.
2. Dane dostępowe R2 (panel Cloudflare, R2, Manage API tokens; bucket `serwerek-backups`), potem:

       export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_REGION=auto \
         RCLONE_CONFIG_R2_ACCESS_KEY_ID=... RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=... RCLONE_CONFIG_R2_ENDPOINT=https://<konto>.r2.cloudflarestorage.com
       rclone copy R2:serwerek-backups ./restore --include "*<ts>*"

3. Klucz prywatny przynieś na chwilę (z komputera właściciela albo z menedżera haseł), odszyfruj, usuń:

       age -d -i serwerek-backups.agekey -o secrets.tar.gz restore/secrets-<ts>.tar.gz.age && tar xzf secrets.tar.gz -C /
       for f in restore/*.age; do age -d -i serwerek-backups.agekey -o "${f%.age}" "$f"; done
       shred -u serwerek-backups.agekey

   (Jeśli nowy serwer ma znów trzymać klucz jak dzisiejszy, odłóż go do `/root/.ai-secrets/age/` z prawami 600 zamiast `shred`.)
4. `tar xzf configs-<ts>.tar.gz -C /`, `systemctl daemon-reload`, uruchom stosy (`docker compose up -d db` w katalogu
   każdej aplikacji), odtwórz zrzuty jak wyżej (użytkownik z `db.env`), potem aplikacja (wydanie z manifestu albo `deploy.sh`),
   tunel (`cloudflared-serwerek`), timery. Całość krok po kroku: `docs/operations/WAKE-UP.md`.
