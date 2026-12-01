# START: produkcja na jednej stronie

Dla agenta albo człowieka, który pierwszy raz dotyka produkcji. Każdy punkt prowadzi do pełnego opisu. Zasady (zgody,
sekrety, niezmienniki) są w [`../../CLAUDE.md`](../../CLAUDE.md); ta strona ich nie zastępuje. Bez sekretów.

## 1. Dostęp

- `ssh serwerek` (root, tylko klucz; alias w `~/.ssh/config` maszyny roboczej). Jeden serwer produkcyjny: [`SERWEREK.md`](SERWEREK.md) §2.
- Sekrety agenta: `source /root/.ai-secrets/load-secrets.sh` na serwerze. Nigdy nie wypisuj wartości.
- Każda zmiana na serwerze: `AI_AGENT=<nazwa> ai-log "co i dlaczego"`; przed edycją pliku `cp -a plik plik.bak-<data>`.
- Kod: GitHub `pawelekbyra/polutek-pl`, gałąź `main`, `gh` zalogowany na maszynie roboczej.

## 2. Wydanie od A do Z (bez pytania o zgodę)

```bash
# A. maszyna robocza: gałąź -> PR
git switch -c fix/<nazwa> && git push -u origin HEAD && gh pr create --fill
# B. lokalne CI + scalenie (scala tylko przy PASS, raport CI trafia na serwer do /opt/serwerek/releases/ci-reports/)
LOCAL_CI=1 scripts/ops/mergedeploy.sh <PR> <gałąź> <prefiks> --no-deploy
# C. serwer: budowa na maszynie tymczasowej (sama przechodzi w tło; ok. 7-12 min, ok. 0,07 EUR)
ssh serwerek
T=/opt/serwerek/releases/tools/deploy/release
SHA=$(git -C /opt/serwerek/releases/repo.git ls-remote origin main | cut -f1)
$T/release-build.sh $SHA
tail -f $(ls -t /opt/serwerek/releases/logs/build-*.log | head -1)   # koniec: "DONE (full)" i ścieżka manifestu
# D. podgląd, potem wydanie (backup i zrzut bazy robi skrypt sam)
M=/opt/serwerek/releases/<tag>/manifest.json
$T/release-deploy.sh $M --check        # obrazy, ledger, kotwica, migracje; nic nie zmienia
$T/release-deploy.sh $M                # ostatnia linia logu: "OK: polutek-app:<tag> is live"
```

E. **Weryfikacja** (zawsze, po każdym wydaniu):

```bash
cat /opt/serwerek/releases/.current-release                       # nowy tag
cd /opt/serwerek/apps/polutek && docker compose ps                 # app, encoder, collector, admin: running/healthy
curl -s -o /dev/null -w "%{http_code}\n" https://www.pawelperfect.com/api/health   # 200
docker compose logs --since 10m app | grep -i -E "error|fatal" | head              # pusto albo nic nowego
$T/release-gc.sh --list                                            # żadna maszyna budująca nie została
```

Plus smoke na stronie (strona główna, odtworzenie filmu, logowanie). Raport bez CI tylko awaryjnie:
`RB_ALLOW_NO_CI=1 RB_NO_CI_REASON="<powód>"` (zostaje w manifeście i ledgerze). Szczegóły: [`RELEASE-PROCESS.md`](RELEASE-PROCESS.md).

## 3. Rollback

- **Własne wydanie, które nie przeszło weryfikacji, cofasz sam, bez pytania:** `$T/release-deploy.sh --rollback`
  (wraca do `.previous-release`), potem weryfikacja jak wyżej, `ai-log` i informacja dla właściciela.
- Rollback cofa kod, nie schemat bazy. Przywrócenie zrzutu `pre-deploy-*` (po migracji niszczącej) i cofanie cudzych
  wydań tylko za zgodą właściciela.
- Proces wydań nie działa (np. API Hetzner): tryb awaryjny `deploy.sh` ([`SERWEREK.md`](SERWEREK.md) §7), potem `$T/release-deploy.sh --sync-env`.

## 4. Czy kopie działają (tylko odczyty)

```bash
cat /var/lib/serwerek/backup-hourly-last    # dobrze: "<epoch> ok ts ... r2:ok ...", epoch < 2 h temu
cat /var/lib/serwerek/backup-last           # dobrze: "<epoch> ok <ts>" z ostatniej nocy (02:30)
cat /var/lib/serwerek/restore-test-last     # dobrze: "ok ... restore errors 0, R2 copy present", < 8 dni
tail -n 1 /var/log/serwerek/backup.log      # dobrze: "== done fail=0"
date -d @<epoch>                            # epoch na datę
/opt/serwerek/scripts/restore-drill.sh      # pełna próba w tymczasowym kontenerze; dobrze: "RESULT: PASS"
```

Klucz prywatny `age` do kopii w R2: na serwerze (`/root/.ai-secrets/age/`) i w dwóch kopiach na komputerze właściciela.
Odtwarzanie: [`../../deploy/serwerek/RESTORE.md`](../../deploy/serwerek/RESTORE.md); opis kopii: [`SERWEREK.md`](SERWEREK.md) §9.

## 5. Pierwsze 5 minut przy awarii (tylko odczyty)

```bash
ssh serwerek
cd /opt/serwerek/apps/polutek && docker compose ps
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/health          # lokalnie
curl -s -o /dev/null -w "%{http_code}\n" https://www.pawelperfect.com/api/health   # przez Cloudflare
docker compose logs --tail 100 app
tail -n 50 /var/log/serwerek/alerts.log; systemctl --failed; df -h /; free -m
tail -n 20 /var/log/serwerek/changes.log                                           # kto co ostatnio zmieniał
```

Lokalnie 200, publicznie nie: tunel (`systemctl status cloudflared-serwerek`). Strona leży po Twoim wydaniu: rollback (pkt 3).
Reszta (restart, baza, DNS, tunel, Stripe) tylko za zgodą. Tabela objawów: [`RUNBOOK-AWARII.md`](RUNBOOK-AWARII.md).

## 6. Stan faktyczny (dokumentacja bywa o krok za)

```bash
git fetch && git log --oneline -5 origin/main && gh pr list           # co jest w main, co otwarte
ssh serwerek 'cat /opt/serwerek/releases/.current-release; \
  T=/opt/serwerek/releases/tools/deploy/release; $T/release-ledger.sh status; $T/release-ledger.sh anchor-check; \
  systemctl list-timers "serwerek-*" "polutek-cron-*" --no-pager | head -20; tail -n 20 /var/log/serwerek/changes.log'
```

Dobrze: `.current-release` wskazuje commit z `main`, ledger `"ok":true`, `anchor: local head = R2 anchor`, timery mają
datę następnego przebiegu. Otwarte prace i to, co czeka na właściciela: [`STATUS.md`](STATUS.md). Raport „co słychać?”:
[`DAILY-BRIEFING.md`](DAILY-BRIEFING.md).
