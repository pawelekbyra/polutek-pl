# Decyzje produktowe właściciela

Data decyzji: **2026-11-30** (właściciel zatwierdził rekomendacje z karty decyzji K05 formułą „tak jak uważasz”).
To jest jedyne miejsce, które mówi, czym ten serwis jest. Gdy inny dokument mówi coś innego, ten dokument wygrywa i tamten trzeba poprawić.
Prace w kodzie wynikające z decyzji są w większości wdrożone (stan 2026-12-01, tabela „Praca w kodzie” niżej). Teksty prawne i `LEGAL_DOCUMENTS_VERSION` nie zostały jeszcze zmienione (prawnik). Na końcu: **log decyzji** (wcześniejsze decyzje właściciela, które nadal obowiązują).

## Profil produktu (K05-P3, wariant A)

- **Premium to płatny produkt** sprzedawany przez Stripe. Dwie stałe opcje czasowe (30 dni, 3 miesiące kalendarzowe), bez subskrypcji; opis: [`../architecture/patron-zone.md`](../architecture/patron-zone.md).
- **Napiwek jest tylko dla posiadaczy aktywnego Premium.** Napiwek niczego nie odblokowuje i nie daje publicznej odznaki. Reguła obowiązuje po stronie serwera, nie tylko w interfejsie: `POST /api/checkout/create-intent` odpowiada 403 `PREMIUM_REQUIRED` kontu bez aktywnego Premium (#2144). Jak to się łączy z kluczami Stripe (Premium testowe, napiwki live): [`../architecture/payments-and-tips.md`](../architecture/payments-and-tips.md), „Klucze Stripe: Premium a napiwek”.
- **Nie sprzedajemy cudzych treści i nie robimy wypłat.** Wyłączniki `PLATFORM_GATE_SALES` i `PLATFORM_GATE_PAYOUTS` zostają wyłączone. Płatny jest wyłącznie dostęp Premium do filmów wskazanych przez właściciela (`PREMIUM_PASS_VIDEO_SLUGS`). Twórcy kanałów nie mają obiecanego przychodu ani udziału.
- Filmy poza Premium zostają darmowe (poziomy `PUBLIC` i `LOGGED_IN`). Dostęp Premium to osobny karnet (`xp.premium_pass:<userId>`), nigdy `PatronGrant`; `PatronGrant` to nadal prywatna ewidencja wpłat (`CLAUDE.md` §4.1).
- Strona zostaje w becie (`noindex`) do osobnej decyzji właściciela o starcie publicznym. Zakładanie kanałów zostaje „na zaproszenie” (`PLATFORM_GATE_CHANNEL_CREATION=invite`).
- Sprzedawcą jest PAWEŁ PERFECT INC. (nazwa od 2026-12-31; wcześniej m.in. POLUTEK MEDIA P.S.A., od 2026-12-09 sp. z o.o.; ustawienie VAT w `lib/config/vat.ts` do potwierdzenia przez księgową). Ta decyzja niczego nie rozstrzyga w sprawie podatków.
- Zastępuje: „serwis niekomercyjny” (STATUS.md, README, `payments-and-tips.md`) oraz kierunek „platforma jako sprzedawca z wypłatami dla twórców” (`multi-creator-platform.md`; etapy sprzedaży i wypłat są wstrzymane).

**Stan produkcji w chwili decyzji (raport K05, odczyt):** Premium w trybie `stripe` na kluczach TESTOWYCH (widoczność `all`), napiwki na kluczach prawdziwych, sprzedaż i wypłaty wyłączone, strona w becie. **Przejście Premium na klucze prawdziwe (live) wymaga osobnej zgody właściciela** i spełnienia warunków z sekcji „Zanim ruszą prawdziwe płatności Premium”.

## Decyzje DP01–DP09

| ID | Decyzja | Wybór | Co z tego wynika |
|---|---|---|---|
| DP01 | Spór i zwrot a dostęp Premium | rozstrzygnięta 2026-11-25, wdrożona (#2128) | Spór otwarty lub przegrany zawiesza/odbiera dostęp, wygrany przywraca; `patron-zone.md`, `payments-and-tips.md`. |
| DP02 | Kanał po usunięciu konta właściciela | **A**: kanał znika razem z kontem po **30 dniach karencji** (czas na zmianę zdania), potem dane są kasowane | **Zbudowane w K26 (2026-11-30)**: kanał ukryty od razu, logowanie przed terminem przywraca konto i kanał, e-mail z datą do twórcy, kasowanie po terminie cronem `purge-expired-deletions` (timer zainstalowany 2026-12-01 w dryRun, **na żywo od 2026-12-02** za zgodą właściciela; awaryjny powrót do dryRun: `CRON-DRYRUN-TO-LIVE.md`); `CLAUDE.md` §4.33. |
| DP03 | Potwierdzenie tożsamości admina przy pieniądzach | **A**: ponowne hasło lub ponowne logowanie przed każdym zwrotem i ręczną zmianą płatności | **Zbudowane w K08 (2026-11-30, #2146)**: zwrot i synchronizacja sporu wymagają logowania z ostatnich 10 minut; odmowa w `AuditLog` (`ADMIN_MONEY_REAUTH_REQUIRED`). Druga osoba zatwierdzająca (wariant B) odrzucona: jest jeden admin. |
| DP04 | Jak długo sesja jest „świeża” przy wrażliwych operacjach | **A**: **10 minut** (obecna wartość) | Bez zmiany w kodzie; wartość zatwierdzona. |
| DP05 | Jak szybko po odebraniu dostępu wideo ma przestać grać | **B**: podpisane adresy treści chronionych skrócone do **5 minut** (dziś 30; dla publicznych 6 godzin bez zmian), bo Premium jest płatne | **Zbudowane w K29 (2026-11-30, #2147)**: tokeny treści chronionych 5 minut (`HLS_TOKEN_TTL_PROTECTED_SECONDS`). Natychmiastowa blokada (C) odrzucona jako osobny, kosztowny projekt. |
| DP06 | Awaria usługi logowania: zamknąć czy wpuszczać | **B dla widzów** (zalogowani działają do końca sesji, nowe logowania wstrzymane), **A dla panelu admina i wszystkiego, co dotyczy pieniędzy** (zamknięte). Wpuszczanie wszystkich (C) wykluczone. | **Zbudowane 2026-11-30 (K09):** gdy sprawdzenie sesji zawodzi, ścieżki oglądania (strona główna/odtwarzacz, kanał, playlisty, `/api/access`, `/api/media-source`, postęp) przyjmują tożsamość potwierdzoną dla tego samego ciasteczka w ostatnich **10 minutach** (pamięć procesu, nigdy dłużej niż sesja, bez roli admina; Premium i konto nadal sprawdza baza). Płatności, Premium-zakup, status płatności i rola admina czytają sesję bez cache i odpowiadają **503 AUTH_UNAVAILABLE** z komunikatem. Panel admina (osobna aplikacja, Cloudflare Access) już wcześniej zamykał się z ekranem „spróbuj ponownie”. Kod: `lib/auth/session-fallback.ts`, `lib/auth/availability.ts`. |
| DP07 | Cel niezawodności | **C** teraz: bez deklaracji, tylko pomiary; po 2–3 miesiącach pomiarów przegląd i wtedy cel A (99% w miesiącu) | K35–K36 mierzą, nie obiecują. Żadnej publicznej obietnicy dostępności do czasu przeglądu. |
| DP08 | Ile danych wolno stracić (RPO) i jak długo odtwarzać (RTO) | **Obowiązuje (od 2026-11-30): baza produkcyjna co godzinę, RPO do 1 h**, odtworzenie w kilka godzin. (Decyzja brzmiała „A teraz: raz na dobę; B przed prawdziwymi płatnościami: co godzinę”; wariant B wdrożono od razu, więc A nie jest już stanem.) | Kopia co godzinę i próba odtworzenia (K32/K36, #2145) działają: `backup-hourly.sh` (timer co godzinę, 48 h lokalnie, 30 dni zaszyfrowane w R2 `hourly/`, alarm przy kopii starszej niż 2 h), obok nocnej kopii 02:30 i zrzutu przed każdym wydaniem; `restore-drill.sh` na żądanie, `restore-test.sh` co tydzień. Opis, koszt i jak sprawdzić: `SERWEREK.md` §9, [`START.md`](START.md). Otwarte: kopia plików wideo (R2 ma dziś jedną kopię). |
| DP09 | Miesięczny limit wydatków | **A**: **twardy limit 50 EUR miesięcznie** na serwis i usługi zewnętrzne. **To wartość robocza; właściciel może ją zmienić w dowolnej chwili.** | Nic ponad limit (w tym płatne testy obciążenia K33/K38–K39) nie jest uruchamiane bez zgody właściciela. Znany koszt budowy wydania: ok. 0,07 EUR za wydanie (log `/opt/serwerek/releases/costs.log`). Miesięczny raport kosztów względem limitu: do zrobienia (K33). |

Zasada wydatków z `STATUS.md` („nic za pieniądze bez zgody”) zostaje: nowe płatne usługi i subskrypcje nadal tylko za zgodą właściciela; DP09 dodaje twardy sufit miesięczny.

## Zanim ruszą prawdziwe płatności Premium (warunki live)

Wszystkie punkty muszą być spełnione, a przełączenie na klucze prawdziwe robi się wyłącznie na zgodę właściciela i **nie przed 1.01.2027** (start JDG sprzedawcy). Stan 2026-12-01: spełnione 1, 3, 4, 5; otwarte 2. Kroki techniczne i w Stripe, procedura przełączenia i wyłączenia: [`PREMIUM-GO-LIVE.md`](PREMIUM-GO-LIVE.md).

1. Serwerowa kontrola Premium przy napiwku (K05-P2) i test „ukryte w UI = zablokowane w API”: **zrobione** (#2144).
2. Teksty prawne zgodne z profilem (**otwarte**, prawnik). Dziś obowiązujący regulamin i polityka (`LEGAL_DOCUMENTS_VERSION = 2026-10-11`) nadal opisują serwis jako niekomercyjny, a `/regulamin-premium` jest projektem; aktualizację robi prawnik razem z podniesieniem `LEGAL_DOCUMENTS_VERSION` (`../architecture/patron-zone-audit.md`, P0-4). Ten zapis niczego w nich nie zmienia.
3. DP05: adresy odtwarzania 5 minut: **zrobione** (#2147).
4. DP08: kopia bazy co godzinę, potwierdzona próbą odtworzenia (wykonane 2026-11-30, wynik w `SERWEREK.md` §9; przed live sprawdzić jeszcze raz).
5. DP03: ponowne potwierdzenie admina przy zwrotach: **zrobione** (#2146).

## Praca w kodzie, która z tych decyzji jeszcze wynika

| Decyzja | Praca | Pakiet |
|---|---|---|
| Profil: napiwek tylko dla Premium | Kontrola Premium po stronie serwera w `/api/checkout/create-intent` (403 `PREMIUM_REQUIRED`) plus testy: **zrobione** (#2144). Skrypt raportu flag (K05-P1): otwarte | K05 |
| Profil: spójność tekstów | Regulamin, polityka, `/regulamin-premium`, `TipDisclaimerStep`, e-maile zgodne z profilem; podniesienie `LEGAL_DOCUMENTS_VERSION` | prawnik + dev, przed live |
| DP02 | Kasowanie kanału po 30 dniach od usunięcia konta, komunikat: zbudowane (#2152), timer na żywo od 2026-12-02 | K26 |
| DP03 | Ponowne logowanie przed zwrotem i sporem: **zrobione** (#2146) | K08 |
| DP04 | Brak (10 minut już obowiązuje) | n/d |
| DP05 | Skrócenie TTL adresów treści chronionych z 30 do 5 minut: **zrobione** (#2147) | K29 |
| DP06 | Zachowanie przy awarii logowania: widz B, admin i pieniądze A: **zrobione** (#2154) | K09 |
| DP07 | Pomiary jakości odtwarzania i dostępności, przegląd po 2–3 miesiącach | K35–K36 |
| DP08 | Kopia bazy co godzinę i test odtwarzania: **zrobione** (#2145); ocena kopii wideo: otwarte | K32, K36 |
| DP09 | Raport kosztów względem limitu: otwarte; brak płatnych testów bez zgody: obowiązuje | K33, K38–K39 |

Inne, bez decyzji do podjęcia: rejestracja jest dziś otwarta dla każdego i nie ma przełącznika „zamknij rejestrację” (osobna funkcja, jeśli właściciel zechce). Premium w trybie testowym przy widoczności `all` pozwala każdemu „kupić” dostęp testową kartą Stripe do dwóch filmów testowych; to świadomy stan przed startem.

## Log decyzji (ADR w skrócie)

Decyzje właściciela, które nadal obowiązują, od najnowszych. Nowa decyzja: wiersz na górze (data, decyzja, skąd, gdzie w kodzie/dokumentach); decyzja zastąpiona zostaje z dopiskiem „zastąpiona przez …”. Badania z `docs/audit/2026-10-12/` i `2026-10-13/` to materiał, nie decyzje.

| Data | Decyzja | Gdzie |
|---|---|---|
| 2026-12-08 | Odtwarzacz jak duże serwisy: do pierwszej klatki okładka = pierwsza klatka filmu, przy przełączaniu ostatnia klatka, nigdy czarna ramka (zastępuje „bez okładki w odtwarzaczu” z 2026-10-04) | `VIDEO-PIPELINE.md` §11, `../architecture/public-shell-and-player.md` |
| 2026-11-30 | Profil produktu (Premium płatne, napiwek tylko dla Premium, bez sprzedaży cudzych treści i wypłat) i DP02–DP09 (wyżej) | ten dokument, `CLAUDE.md` §1 |
| 2026-11-30 | Wydatki: twardy limit 50 EUR miesięcznie (DP09); nowe płatne usługi nadal tylko za zgodą | wyżej |
| 2026-11-30 | Audyt i naprawy prowadzą agenci Claude; Codex wyłączony | `CLAUDE.md` §9 |
| 2026-11-26 | Własna wysyłka poczty z serwera (mail-lab) wycofana; 2026-12-01 kod `EMAIL_OWN_*` usunięty | `MAIL-LAB.md`, `MAIL-OWN-TRANSPORT.md` |
| 2026-11-25 | DP01: spór otwarty lub przegrany zawiesza/odbiera Premium, wygrany przywraca | `../architecture/patron-zone.md` |
| 2026-11-05 | Napiwek dostępny tylko dla posiadaczy aktywnego Premium (przycisk „Napiwkuj” w Hero) | `CLAUDE.md` §4.10 |
| 2026-12-10 | Napiwki wyłączone aż do startu prawdziwej sprzedaży (blokada w kodzie i w Cloudflare); Premium testowe bez zmian | [`payments-and-tips.md`](../architecture/payments-and-tips.md), „Napiwki wyłączone” |
| 2026-11-03 | Logo w pasku: okularki (prace nad symbolem porzucone, warianty w archiwum) | `../architecture/brand-and-ui.md` |
| 2026-11-02 | VAT: sprzedawca (JDG od 2027-01-01) zwolniony, kod gotowy na przełączenie (`VAT_STATUS`) | `../architecture/INVARIANTS.md` dodatek A |
| 2026-10-28 | Vercel wyłączony jako hosting produkcji | `STATUS.md` |
| 2026-10-21 | Strefa patrona (Premium) to produkt końcowy, bez wycofania | `../architecture/patron-zone.md` |
| 2026-10-13 | Platforma wielu twórców budowana etapami za wyłącznikami (zawężona 2026-11-30: bez sprzedaży i wypłat) | `../architecture/multi-creator-platform.md` |
| 2026-10-07 | GitHub (`main`) jest jedynym źródłem prawdy; praca bez GitHuba na serwerze wycofana | `CLAUDE.md` §0 |
| 2026-10-07 | Domena `pawelperfect.pl` nieodnawiana; nic od niej nie zależy | `DOMENA-PAWELPERFECT-PL.md` |
| 2026-10-05 | Język: konto → cookie → kraj PL → przeglądarka → `en`; zmiana języka zapisuje się w koncie | `../architecture/i18n-and-legal.md` |
| 2026-10-05 | Panel administratora jako osobna aplikacja `admin.pawelperfect.com` (12 decyzji z `admin-panel.md` §7), logowanie przez Cloudflare Access | `../architecture/admin-panel.md` |
| 2026-10-05 | Martwe tabele i kolumny wolno usuwać migracją po kopii, w dwóch wdrożeniach | `CLAUDE.md` §4.0 |
| 2026-10-04 | Jedyne konto ADMIN na `www`: `pawel.perfect@gmail.com` | `CLAUDE.md` §0 |
| 2026-10-04 | Odprawa dzienna bez autonomicznego agenta na serwerze; działania tylko po zgodzie w czacie | `DAILY-BRIEFING.md` |
| 2026-10-03 | CSP z `'unsafe-inline'` na stronie (znana słabość; nonce to osobny plan) | `../architecture/INVARIANTS.md` §4.21 |
| 2026-10 | Jedno źródło wideo: własny HLS; wszystko na jednym serwerze; dwa poziomy dostępu (`PUBLIC`, `LOGGED_IN`) | `CLAUDE.md` §4.17 |
| 2026-10 | Logowanie: Google, klucz dostępu i hasło; Apple/Microsoft dopiero przy większym ruchu | `../architecture/auth-better-auth.md` |
| 2026-10 | Pasek zbiórki ustawiany ręcznie, bez kwot; krótkie adresy filmów wstrzymane | `../architecture/premieres-and-fundraising.md` |

Drobne decyzje wyglądu (odstępy, kolory plakietek, lista języków z flagami, ikony) są w dokumentach tematów i w `../architecture/brand-and-ui.md`.
