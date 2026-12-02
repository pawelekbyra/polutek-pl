# START: produkcja na jednej stronie

Dla agenta albo człowieka, który pierwszy raz dotyka produkcji. Każdy punkt prowadzi do pełnego opisu. Zasady (zgody,
sekrety, niezmienniki) są w [`../../CLAUDE.md`](../../CLAUDE.md); ta strona ich nie zastępuje. Bez sekretów.

## 1. Dostęp

- **Gdzie pracuje agent („maszyna robocza”):** na komputerze właściciela (Windows; repo, `gh`, lokalne CI, `ssh serwerek`
  z kluczami z jego `~/.ssh`) albo bezpośrednio na serwerze (`ssh serwerek`, potem praca jako root). Innej maszyny roboczej
  nie ma; dawna `TAKT` nie jest używana.
- `ssh serwerek` (root, tylko klucz; alias w `~/.ssh/config` komputera właściciela). Jeden serwer produkcyjny: [`SERWEREK.md`](SERWEREK.md) §2.
- Sekrety agenta: `source /root/.ai-secrets/load-secrets.sh` na serwerze (z komputera właściciela:
  `ssh serwerek 'source /root/.ai-secrets/load-secrets.sh && <polecenie>'`). Wolno ich używać bez pytania, nigdy nie
  wypisuj wartości; pełna reguła: [`../../CLAUDE.md`](../../CLAUDE.md) §8.1.
- Każda zmiana na serwerze: `AI_AGENT=<nazwa> ai-log "co i dlaczego"`; przed edycją pliku `cp -a plik plik.bak-<data>`.
- Kod: GitHub `pawelekbyra/polutek-pl`, gałąź `main`, `gh` zalogowany na komputerze właściciela.

**Jeden agent naraz: czy ktoś już pracuje?** Przed scaleniem, wydaniem albo zmianą na serwerze sprawdź (same odczyty):

```bash
ssh serwerek 'tail -n 15 /var/log/serwerek/changes.log'            # wpisy ai-log z ostatniej godziny = ktoś pracuje
ssh serwerek 'pgrep -af "release-build|release-deploy|deploy.sh|deploy-admin.sh"; ls -t /opt/serwerek/releases/logs | head -3'
ssh serwerek '/opt/serwerek/releases/tools/deploy/release/release-gc.sh --list'   # żywa maszyna budująca = trwa build
gh pr list --state open                                            # otwarte PR-y innych agentów (autor, gałąź, czas)
git worktree list                                                  # worktree w lokalnym repo właściciela
```

Świeży wpis albo trwający build lub deploy innego agenta: nie scalaj i nie wydawaj, zapytaj właściciela. Dwa wdrożenia
naraz i tak się wykluczą (blokady `/opt/serwerek/apps/polutek/.deploy.lock` i `/opt/serwerek/releases/.build.lock`;
drugi kończy się błędem), ale scalenia do `main` nic nie blokuje.

## 2. Wydanie od A do Z (bez pytania o zgodę)

```bash
# A. komputer właściciela: gałąź -> PR
git switch -c fix/<nazwa> && git push -u origin HEAD && gh pr create --fill
# B. lokalne CI + scalenie (scala tylko przy PASS, raport CI trafia na serwer do /opt/serwerek/releases/ci-reports/)
#    ZAWSZE --no-deploy: bez tej flagi skrypt po scaleniu uruchamia awaryjny deploy.sh, który buduje obrazy NA produkcji
#    z pominięciem manifestu, ledgera i raportu CI. Wdrożenie robią kroki C i D.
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

**PR tylko z dokumentacją** (`docs/**` i pliki `*.md`, poza `public/`): nie wymaga wydania, bo obraz aplikacji go nie
zawiera (`.dockerignore` pomija `docs/`, a obraz uruchomieniowy kopiuje tylko build, `public/` i kod); nie uruchamia CI
GitHuba (filtr `paths-ignore` w `ci.yml`, [`CI.md`](CI.md)). Można go scalić po lokalnym `npm run quality:docs` (0 problemów):
`SKIP_CI=1 scripts/ops/mergedeploy.sh <PR> <gałąź> docs --no-deploy`. Po scaleniu wydanie (kroki C-E) jest potrzebne tylko
wtedy, gdy zmienił się kod albo obraz; kopia dokumentacji na serwerze (`/opt/serwerek/docs`) odświeża się tylko przy
`deploy.sh`, więc może być o krok za repo.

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

## 7. Gdzie są klucze i sekrety

Tu są tylko namiary, nigdy wartości. Zasady obchodzenia się z sekretami: [`../../CLAUDE.md`](../../CLAUDE.md) §8.1.

**Komplet u właściciela.** Na pulpicie komputera właściciela leży folder `KLUCZE-WSZYSTKIE-2026-12-02`: pełna kopia 1:1 sekretów z serwera
na dzień 2026-12-02 (ścieżki odpowiadają ścieżkom na serwerze) plus podfolder `komputer-ssh/` z kluczami SSH komputera. W środku
jest INDEKS.md: spis plików i nazw zmiennych, bez wartości. Najważniejsze pliki według INDEKS.md:

| Plik | Do czego |
|---|---|
| `serwerek-backups.agekey` (`root/.ai-secrets/age/`) | klucz prywatny `age`: odszyfrowanie kopii zapasowych z R2 |
| `secrets.env` | tokeny operatora: Cloudflare, Hetzner, R2, Stripe, Resend, SES, dostęp do PP Support |
| `app.env` | produkcyjne środowisko aplikacji |
| `backup.env` | klucze kopii zapasowych (R2, `AGE_RECIPIENT`) |
| `tunnel.env` | token tunelu Cloudflare |
| klucz SSH wdrożeniowy GitHub (`codex_polutek_deploy`) | serwer pobiera kod przy wydaniach |

**Dostęp do serwera.**

- Klucze SSH komputera właściciela: `C:\Users\Administrator\.ssh` (`id_ed25519`, `polutek_ed25519`, `pracownia_ed25519`, `polutek_winscp.ppk` dla WinSCP, plik `config` z aliasem `serwerek`). Kopia: `KLUCZE-WSZYSTKIE-2026-12-02\komputer-ssh\`.
- Połączenie: `ssh serwerek` (alias z `~/.ssh/config`; adres i użytkownik: [`SERWEREK.md`](SERWEREK.md) §2). WinSCP: z kluczem `polutek_winscp.ppk`.
- Serwer ma własny klucz tylko do GitHuba (tylko odczyt): `/root/.ssh/codex_polutek_deploy`, alias `github-codex`; kopia jest w komplecie. To nie jest klucz do wejścia na serwer.
- Tokeny API operatora (Cloudflare, Hetzner, Resend, Stripe) są w `/root/.ai-secrets/secrets.env` na serwerze i w kopii na pulpicie; agent używa ich przez `source /root/.ai-secrets/load-secrets.sh`. `GITHUB_TOKEN` w tym pliku bywa pusty: do GitHuba agent używa `gh` z komputera właściciela ([`ACCOUNTS.md`](ACCOUNTS.md) 2.3).
- **Gdy SSH nie działa (awaria): wolno bez pytania** użyć konsoli, trybu rescue i resetu serwera przez Hetzner Cloud API
  (`POST https://api.hetzner.cloud/v1/servers/<id>/actions/request_console`, `enable_rescue`, `reset`; `curl` z nagłówkiem
  `Authorization: Bearer $HETZNER_API_TOKEN`; narzędzie `hcloud` nie jest zainstalowane). Przy martwym SSH token bierze się
  z kopii `secrets.env` na komputerze właściciela, tylko do zmiennej środowiska, nigdy na czat. Dalej plan z [`RUNBOOK-AWARII.md`](RUNBOOK-AWARII.md) i [`SNAPSHOT-RESTORE.md`](SNAPSHOT-RESTORE.md); po wszystkim
  `ai-log` i informacja dla właściciela. Inne zmiany w Hetznerze (kasowanie serwera lub dysku, zmiana typu, firewalle,
  snapshoty, wolumeny i inne płatne dodatki) tylko za zgodą właściciela.

**Zasady dla agenta** (pełne: `CLAUDE.md` §8.1). Agent może bez pytania używać tokenów z serwera (`/root/.ai-secrets` przez
`load-secrets.sh`, `/opt/serwerek/apps/polutek/*.env`) i z kopii na komputerze właściciela, który jest zaufaną maszyną.
Wartości nigdy nie trafiają na czat, do repo ani na obce i tymczasowe maszyny (np. maszyny budujące wydania). Zmiany
pieniężne i zmiany kont tylko za zgodą.

**Źródło prawdy.** Dla działającej produkcji są to pliki na serwerze. Kopia na pulpicie służy do odtwarzania i dla właściciela; po
każdej rotacji sekretów trzeba ją odświeżyć.

**Czego w komplecie nie ma.** Haseł do paneli (Cloudflare, Hetzner, GitHub, Stripe, Google, Resend, AWS SES): są w menedżerze haseł
właściciela, agent o nie nie prosi i działa na tokenach API. Sekretów Workerów Cloudflare: są tylko w panelu Cloudflare.

**Zalecenie.** Kopia offline klucza `age` (pendrive albo menedżer haseł): dzięki niej kopie z R2 da się odczytać także po utracie serwera i komputera jednocześnie.
