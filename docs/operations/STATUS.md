# Stan prac

Jedyna lista otwartych prac. Aktualizuj ją w tym samym PR, który coś zamyka albo otwiera. Rzeczy zrobionych tu nie
trzymamy (są w git i w logu decyzji [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md)). **Przed uznaniem punktu za
otwarty sprawdź stan faktyczny** (`git log origin/main`, `gh pr list`, serwer, DNS): ten plik bywa o krok za rzeczywistością.

Ostatnia aktualizacja: 2026-12-01 (porządek dokumentacji; stan z `main` po #2162).

## Jak wznowić pracę

1. Przeczytaj [`../../CLAUDE.md`](../../CLAUDE.md) i [`../README.md`](../README.md) (mapa, słownik, reguły).
2. Właściciel pisze po polsku; pytaj go tylko o rzeczy z `CLAUDE.md` §0 (produkcja, wydatki, hasła, kasowanie).
3. Gdy pyta „co słychać?”: skill `odprawa` ([`DAILY-BRIEFING.md`](DAILY-BRIEFING.md)).
4. Praca: gałąź → PR → CI (GitHub + lokalne) → scalenie z raportem CI → wydanie bez pytania o zgodę, z backupem i rollbackiem ([`RELEASE-PROCESS.md`](RELEASE-PROCESS.md)).

## Stan produkcji

- `www.pawelperfect.com` na serwerku Hetzner **CX33** (4 vCPU, 8 GB RAM, 80 GB; powiększony z CPX22 2026-11-02), Docker za Cloudflare Tunnel, Postgres 17 i Redis lokalnie. Panel `admin.pawelperfect.com` (Cloudflare Access), PP Support, Odoo i eksperymenty na tym samym serwerze ([`../../deploy/serwerek/SERVER-README.md`](../../deploy/serwerek/SERVER-README.md)).
- **Beta** (`noindex`, pusta mapa strony). **Premium**: tryb `stripe` na kluczach TESTOWYCH, widoczność `all`; napiwki (tylko dla Premium) na kluczach prawdziwych. Sprzedaż, wypłaty: wyłączone. Kanały: na zaproszenie.
- **Wydania** idą nowym procesem (`deploy/release/`): na serwerze leżą manifesty `8095fe4e-b2611301809`, `330b2eda-b2611301821`, `6a84fc0e-b2612011245` (bieżące wydanie: `cat /opt/serwerek/releases/.current-release`). Narzędzia na serwerze są sprzed K06-P5: ledger, kotwica w R2 i obowiązkowy raport CI czekają na instalację (niżej).
- **Kopie:** baza produkcyjna co godzinę (od 2026-11-30, RPO do 1 h), kopia nocna 02:30, test odtworzenia co tydzień i `restore-drill.sh`; wszystko szyfrowane `age` do R2 (30 dni). Oryginały wideo i HLS w R2 bez kopii.
- **Crony:** wszystkie timery z [`SERWEREK.md`](SERWEREK.md) §8 działają; `sweep-routeless-assets` i `purge-expired-deletions` **tylko w dryRun** od 2026-12-01.
- **Poczta:** Amazon SES (główny), Resend (awaryjny); własny tor (mail-lab, `EMAIL_OWN_*`) wycofany.
- **Bramki jakości:** `typecheck-all` (z testami) zielone od 2026-12-01; `audit` czerwony od wieczora 2026-12-01 przez nową lukę `ws` < 8.23 (high, poprawka dostępna: otwarta praca nr 0); GitHub Actions `ci.yml` działa na PR-ach do `main`.

## Otwarte prace (kolejność proponowana)

| # | Praca | Co dalej | Gdzie |
|---|---|---|---|
| 0 | Aktualizacja `ws` do >= 8.23 (luka high, bramka `audit` lokalnego CI blokuje raport do wydania) | osobny PR z `package-lock.json` | [`LOCAL-CI.md`](LOCAL-CI.md) |
| 1 | Instalacja narzędzi wydań K06-P5..P7 na serwerze (ledger, `adopt` trzech manifestów, kotwica w R2, `chattr +a`) | kroki z „Wdrożenie K06-P7 na serwerze” | [`RELEASE-PROCESS.md`](RELEASE-PROCESS.md) |
| 2 | Crony kasujące z dryRun na żywo | przejrzeć wyniki dryRun, zgoda właściciela, każdy cron osobno | [`CRON-DRYRUN-TO-LIVE.md`](CRON-DRYRUN-TO-LIVE.md) |
| 3 | Raport kosztów względem limitu 50 EUR (DP09, K33) | zbudować (dziś tylko `costs.log` wydań) | [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md) |
| 4 | Raport flag produktu (K05-P1) | skrypt pokazujący stan przełączników produkcji | j.w. |
| 5 | Ocena kopii plików wideo (R2 ma jedną kopię) | propozycja z kosztem, decyzja właściciela | [`SERWEREK.md`](SERWEREK.md) §9 |
| 6 | Pozostałe pakiety badania platformy (K01–K40) | według roadmapy, zakres zatwierdza właściciel | [`ROADMAPA-NAPRAW.md`](../audit/2026-11-01-platform-research/ROADMAPA-NAPRAW.md) |
| 7 | Etapy procesu wydań 0, 1, 6 (porządek dysku, osobny projekt Hetzner z własnym tokenem, `deploy.sh` tylko jako tryb awaryjny) | po kilku udanych wydaniach | [`RELEASE-PROCESS.md`](RELEASE-PROCESS.md) |
| 8 | Operacje z audytu: rotacja logów kontenerów, twardsze ustawienia kontenerów, osobna rola bazy bez superusera, `NODE_OPTIONS=--max-old-space-size`, `pg_stat_statements` | małe paczki, każda za zgodą | [`SERWEREK.md`](SERWEREK.md) §15 |
| 9 | Martwe artefakty poczty własnej w repo (`deploy/serwerek/mail-lab/`, jednostki `serwerek-own-mail-events.*`, `scripts/serwerek/own-mail-events.sh`, trasa `app/api/cron/own-mail-events`) | usunąć osobnym PR z kodem (na serwerze już ich nie ma) | [`MAIL-LAB.md`](MAIL-LAB.md) |

## Czeka na właściciela

1. **Prawnik:** regulamin, polityka prywatności i `/regulamin-premium` zgodne z płatnym Premium (szkice: `docs/legal/`), analityka bez zgody (EDPB 2/2023, art. 399 PKE). Warunek sprzedaży Premium na żywo.
2. **Sprzedaż Premium na prawdziwych kluczach:** nie przed 1.01.2027, po warunkach z [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md); osobna zgoda.
3. **2FA i klucze:** TOTP/passkey na kontach (strona, Cloudflare, GitHub, Google, Stripe, PP Support); druga, offline kopia klucza `age` do kopii zapasowych.
4. **Rotacja sekretów** (część kluczy przechodziła przez wiele sesji agentów): plan i okno do ustalenia.
5. **Vercel:** usunięcie pozostałych zasobów w panelu Vercel (Storage, projekt `polutek.pl`, tokeny) i martwego `BLOB_READ_WRITE_TOKEN` z `app.env`. Uwaga (2026-12-01): w projekcie `polutek-pl` podglądy wyłączone, właściciel odpina repozytorium (GitHub > Settings > Applications > Vercel > Configure); wcześniej PR-y dostawały podglądy Vercela (komentarze bota): do decyzji, czy je wyłączyć.
6. **Start publiczny** (zdjęcie `noindex`): wtedy Workers Paid (5 USD/mies.) i ewentualnie większy serwer ([`LOAD-TEST.md`](LOAD-TEST.md)).
7. **Stare gałęzie i workflow:** ok. 70 starych gałęzi bez PR-ów oraz tymczasowe workflow GitHub („Security … (temporary)”, „Next 15 codemod audit”): do przejrzenia i usunięcia.

## Hetzner: powiększenie i przenoszenie

- **Większy serwer:** *Rescale* tego samego serwera (tryb „CPU i RAM”, bez dysku, żeby dało się wrócić); IP i tunel zostają, przerwa kilka minut. Decyzja i koszt: właściciel.
- **Przeniesienie:** *Rebuild* docelowego serwera ze snapshotu ([`SNAPSHOT-RESTORE.md`](SNAPSHOT-RESTORE.md)). **Najpierw zatrzymaj stary serwer** (tunel łączy się od środka; dwie kopie bazy i podwójne crony). Ręczna migracja: [`RESTORE.md`](../../deploy/serwerek/RESTORE.md).

## Koncepty na później (nie budujemy teraz)

- Tłumaczenia filmów i tłumacze w grupie: [`translations-concept.md`](../architecture/translations-concept.md).
- Płatności krypto: [`crypto-gateway-plan.md`](../architecture/crypto-gateway-plan.md), [`payments-resilience.md`](../architecture/payments-resilience.md).
- Własna wysyłka poczty (Mailcow/Listmonk): [`self-hosted-mail-plan.md`](../architecture/self-hosted-mail-plan.md).
- Platforma podglądów per PR „jak Vercel”: [`DEPLOY-PLATFORM-PLAN.md`](DEPLOY-PLATFORM-PLAN.md).
- Funkcje AI w stronie/panelu (np. pierwszy filtr komentarzy).
