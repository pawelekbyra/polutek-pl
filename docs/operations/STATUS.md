# Stan prac

Jedyna lista otwartych prac. Aktualizuj ją w tym samym PR, który coś zamyka albo otwiera. Rzeczy zrobionych tu nie
trzymamy (są w git i w logu decyzji [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md)). **Przed uznaniem punktu za
otwarty sprawdź stan faktyczny** (`git log origin/main`, `gh pr list`, serwer, DNS): ten plik bywa o krok za rzeczywistością.

Ostatnia aktualizacja: 2026-12-02 (stan z `main` po #2166 i odczyt serwera; poprawki po teście zimnego startu).

## Jak wznowić pracę

1. Przeczytaj [`../../CLAUDE.md`](../../CLAUDE.md), [`../README.md`](../README.md) (mapa, słownik, reguły) i [`START.md`](START.md) (produkcja na jednej stronie).
2. Właściciel pisze po polsku; pytaj go tylko o rzeczy z `CLAUDE.md` §0 (produkcja, wydatki, hasła, kasowanie).
3. Gdy pyta „co słychać?”: skill `odprawa` ([`DAILY-BRIEFING.md`](DAILY-BRIEFING.md)).
4. Praca: gałąź → PR → CI (GitHub + lokalne) → scalenie z raportem CI → wydanie bez pytania o zgodę, z backupem i rollbackiem ([`RELEASE-PROCESS.md`](RELEASE-PROCESS.md)).

## Stan produkcji

- `www.pawelperfect.com` na serwerku Hetzner **CX33** (4 vCPU, 8 GB RAM, 80 GB; powiększony z CPX22 2026-11-02), Docker za Cloudflare Tunnel, Postgres 17 i Redis lokalnie. Panel `admin.pawelperfect.com` (Cloudflare Access), Polutek Support, Odoo i eksperymenty na tym samym serwerze ([`../../deploy/serwerek/SERVER-README.md`](../../deploy/serwerek/SERVER-README.md)).
- **Beta** (`noindex`, pusta mapa strony). **Premium**: tryb `stripe` na kluczach TESTOWYCH, widoczność `all`; napiwki **wyłączone** od 2026-12-10 (reguła Cloudflare od razu; blokada w kodzie po wdrożeniu; [`payments-and-tips.md`](../architecture/payments-and-tips.md), „Napiwki wyłączone”). Sprzedaż, wypłaty: wyłączone. Kanały: na zaproszenie.
- **Wydania** idą procesem z `deploy/release/` (blok niżej). Bieżące wydanie: `7b83dce6-b2612012238` (#2166), poprzednie `95941e5d-b2612011654`.
- **Kopie:** baza produkcyjna co godzinę (od 2026-11-30, RPO do 1 h), kopia nocna 02:30, test odtworzenia co tydzień i `restore-drill.sh`; wszystko szyfrowane `age` do R2 (30 dni). Oryginały wideo i HLS w R2 bez kopii.
- **Crony:** wszystkie timery z [`SERWEREK.md`](SERWEREK.md) §8 działają; `sweep-routeless-assets` i `purge-expired-deletions` **na żywo od 2026-12-02** (od 2026-12-01 w dryRun; zgoda właściciela, drop-iny usunięte na serwerze i w repo; awaryjny powrót: [`CRON-DRYRUN-TO-LIVE.md`](CRON-DRYRUN-TO-LIVE.md)).
- **Poczta:** Amazon SES (główny), Resend (awaryjny); własny tor (mail-lab, `EMAIL_OWN_*`) wycofany.
- **Bramki jakości:** `typecheck-all` (z testami) zielone od 2026-12-01; `audit` zielony od #2165 (`ws` ^8.23, GHSA-37g9-w4hg-h9qr); GitHub Actions `ci.yml` działa na PR-ach do `main` i na push do `main` (własny przebieg po scaleniu; `heavy` tylko ręcznie albo z etykietą `ci:heavy` na PR).
- **Porządki 2026-12-01:** martwy kod mail-laba usunięty (#2166); pozostałości Vercela usunięte z repo (#2164), Vercel nie jest potrzebny, ale **nadal wdraża** (zob. „Czeka na właściciela” nr 5).

## Stan narzędzi na serwerze (stan faktyczny)

Sprawdzone na serwerze 2026-12-02 (tylko odczyty); przed poleganiem na tym bloku sprawdź sam (polecenia w bloku o tej samej nazwie w [`RELEASE-PROCESS.md`](RELEASE-PROCESS.md) i w [`START.md`](START.md)).

- **Narzędzia wydań K06-P5..P7 są zainstalowane** (`/opt/serwerek/releases/tools/deploy/release/`, z commita `95941e5d`): ledger działa (łańcuch zgodny, `chattr +a`), kotwica w R2 zgodna z lokalnym końcem łańcucha.
- **Raport CI jest wymagany** do budowy (`/opt/serwerek/releases/ci-reports/`), od 2026-12-26 z zielonego CI GitHuba (`scripts/ops/ship.sh`); jedyny wyjątek to `RB_ALLOW_NO_CI=1` z powodem, widoczny w manifeście i ledgerze.
- **Bieżące wydanie:** `7b83dce6-b2612012238` (`cat /opt/serwerek/releases/.current-release`).
- **Kopie:** godzinowa, nocna, próba odtworzenia i test tygodniowy z wynikiem `ok` (jak sprawdzić: [`SERWEREK.md`](SERWEREK.md) §9).
- `deploy.sh` na serwerze to tylko tryb awaryjny.

## Otwarte prace (kolejność proponowana)

| # | Praca | Co dalej | Gdzie |
|---|---|---|---|
| 1 | Raport kosztów względem limitu 50 EUR (DP09, K33) | zbudować (dziś tylko `costs.log` wydań) | [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md) |
| 2 | Raport flag produktu (K05-P1) | skrypt pokazujący stan przełączników produkcji | j.w. |
| 3 | Ocena kopii plików wideo (R2 ma jedną kopię) | propozycja z kosztem, decyzja właściciela | [`SERWEREK.md`](SERWEREK.md) §9 |
| 4 | Pozostałe pakiety badania platformy (K01–K40) | według roadmapy, zakres zatwierdza właściciel | [`ROADMAPA-NAPRAW.md`](../audit/2026-11-01-platform-research/ROADMAPA-NAPRAW.md) |
| 5 | Etapy procesu wydań 0 i 1 (porządek dysku; osobny projekt Hetzner z własnym tokenem) | etap 1 wymaga decyzji właściciela | [`RELEASE-PROCESS.md`](RELEASE-PROCESS.md) |
| 6 | Operacje z audytu: rotacja logów kontenerów, twardsze ustawienia kontenerów, osobna rola bazy bez superusera, `NODE_OPTIONS=--max-old-space-size`, `pg_stat_statements` | małe paczki, każda za zgodą | [`SERWEREK.md`](SERWEREK.md) §15 |

## Czeka na właściciela

1. **Prawnik:** nowy Regulamin (tekst właściciela, obowiązuje od 2026-12-07) i przepisana polityka prywatności są w serwisie; do przeglądu prawnika razem z analityką bez zgody (EDPB 2/2023, art. 399 PKE). Regulamin obiecuje kilka funkcji, których jeszcze nie ma (wybór aktywacji po 14 dniach, „Odstąp od umowy” w koncie, wzór formularza odstąpienia w mailu, „Zgłoś” bez konta, formularz reklamacji, najniższa cena z 30 dni, faktura na żądanie w kasie, automatyczne wydłużenie Premium po awarii, uprzedzenie o aktywnym Premium przy usuwaniu konta, wiadomość o zmianie regulaminu do wszystkich kont) i nie opisuje napiwków. Warunek sprzedaży Premium na żywo.
2. **Sprzedaż Premium na prawdziwych kluczach:** nie przed 1.01.2027, po warunkach z [`DECYZJE-PRODUKTOWE.md`](DECYZJE-PRODUKTOWE.md); osobna zgoda.
3. **2FA i klucze:** TOTP/passkey na kontach (strona, Cloudflare, GitHub, Google, Stripe, Polutek Support). Klucz prywatny `age` leży dziś na serwerze (`/root/.ai-secrets/age/`) i w dwóch kopiach na komputerze właściciela; zalecana dodatkowa kopia **offline** w menedżerze haseł ([`RESTORE.md`](../../deploy/serwerek/RESTORE.md)).
4. **Rotacja sekretów** (część kluczy przechodziła przez wiele sesji agentów): plan i okno do ustalenia.
5. **Vercel (publiczna druga kopia serwisu):** niepotrzebny, z repo usunięty (#2164), ale **nadal wdraża**. Projekt `polutek-pl` w zespole `pawelperfect-5617s-projects` nie ma żywych wdrożeń, jednak inne konto Vercela (`polutek`, bez dostępu agenta) wciąż robi publiczne wdrożenia Production z `main` (`polutek-pl.vercel.app`, `/api/health` odpowiada 200; sprawdzone 2026-12-02). Właściciel musi w panelu tego konta odpiąć repo i usunąć projekt (oraz w GitHub → Settings → Integrations odpiąć aplikację Vercel), a także skasować pozostałe zasoby (Storage, tokeny); agent tego nie robi. Martwy `BLOB_READ_WRITE_TOKEN` w `app.env` do usunięcia przy najbliższej zmianie `app.env` (za zgodą).
6. **Znak wodny w istniejących filmach:** od 2026-12-06 (decyzja właściciela) znak WWW.PAWELPERFECT.COM to **nakładka w odtwarzaczu** nad paskiem kontrolek, a enkoder domyślnie **nie wypala** znaku (`HLS_WATERMARK_ENABLED`, [`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9). Do zrobienia po wydaniu: wszystkie 5 filmów ma w aktywnych wersjach wypalony znak (v6/v5, POLUTEK.COM lub nowszy), więc trzeba je przekodować bez znaku („Zakoduj ponownie”), inaczej widać dwa napisy. Zostaje: usunięcie starych wersji (za zgodą właściciela), osierocone oryginały i retencja kopii w R2 ([`WATERMARK-BACKFILL.md`](WATERMARK-BACKFILL.md)).
7. **Start publiczny** (zdjęcie `noindex`): wtedy Workers Paid (5 USD/mies.) i ewentualnie większy serwer ([`LOAD-TEST.md`](LOAD-TEST.md)).
8. **Gałęzie i workflow (stan 2026-12-03):** zdalnie są `main`, trzy gałęzie z otwartymi PR (docs/feature-gap-audit #1782, docs/premium-pass-plan #1859, feat/logo-symbol #2072) oraz `feat/email-ses` (zostaje do czasu przeniesienia trasy `/api/webhooks/ses`; zadanie w toku jako gałąź `feat/ses-bounce-webhook`). Sześć dawnych niescalonych gałęzi (docs/polutek-k05-product-profile, docs/polutek-platform-audit, docs/premium-go-live, feat/subscribe-modal-polish, fix/polutek-h1-foundations, fix/polutek-k03-restore-verifier) usunięto 2026-12-01 i zarchiwizowano w `/opt/claude/archiwum/branche-niescalone-2026-12-01.bundle` (wszystkie SHA są w paczce); wartościowe treści przeniesiono do `main`: `PREMIUM-GO-LIVE.md` (#2173), weryfikator K03 (#2174). Odtworzenie gałęzi z paczki: `git fetch /opt/claude/archiwum/branche-niescalone-2026-12-01.bundle refs/remotes/origin/<gałąź>:<gałąź>`. Do przejrzenia i usunięcia zostają tymczasowe workflow GitHub („Security … (temporary)”, „Next 15 codemod audit”).

## Hetzner: powiększenie i przenoszenie

- **Większy serwer:** *Rescale* tego samego serwera (tryb „CPU i RAM”, bez dysku, żeby dało się wrócić); IP i tunel zostają, przerwa kilka minut. Decyzja i koszt: właściciel.
- **Przeniesienie:** *Rebuild* docelowego serwera ze snapshotu ([`SNAPSHOT-RESTORE.md`](SNAPSHOT-RESTORE.md)). **Najpierw zatrzymaj stary serwer** (tunel łączy się od środka; dwie kopie bazy i podwójne crony). Ręczna migracja: [`RESTORE.md`](../../deploy/serwerek/RESTORE.md).

## Koncepty na później (nie budujemy teraz)

- Tłumaczenia filmów i tłumacze w grupie: [`translations-concept.md`](../architecture/translations-concept.md).
- Płatności krypto: [`crypto-gateway-plan.md`](../architecture/crypto-gateway-plan.md), [`payments-resilience.md`](../architecture/payments-resilience.md).
- Własna wysyłka poczty (Mailcow/Listmonk): [`self-hosted-mail-plan.md`](../architecture/self-hosted-mail-plan.md).
- Platforma podglądów per PR „jak Vercel”: [`DEPLOY-PLATFORM-PLAN.md`](DEPLOY-PLATFORM-PLAN.md).
- Funkcje AI w stronie/panelu (np. pierwszy filtr komentarzy).
