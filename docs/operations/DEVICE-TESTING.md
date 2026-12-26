# Testy na wielu urządzeniach i lokalne środowisko z użytkownikiem Premium

Dwa narzędzia, żadne nie dotyka produkcji i żadne nie potrzebuje prawdziwych haseł ani kluczy:

1. `npm run ops:device-shots`: zrzuty ekranu tych samych stron na macierzy urządzeń (Playwright: WebKit, Chromium, Firefox), z listą błędów konsoli, błędów strony i nieudanych żądań.
2. `npm run dev:local-premium`: aplikacja na `http://localhost:3000` z własnym Postgresem, zasianymi kontami (twórca/admin, zwykły użytkownik, użytkownik z AKTYWNYM Premium) i fałszywymi kluczami Stripe. Dzięki temu widać widoki dla zalogowanych: kartę Bramki napiwkowej pod playlistą, filmy Premium, obwódkę awatara twórcy.

## Szybki start (Windows, bez Dockera)

```bash
npm ci                                  # raz
npm run ops:device-shots:install        # raz: przeglądarki Playwrighta (chromium, webkit, firefox, ok. 500 MB w cache użytkownika)
npm run dev:local-premium               # terminal 1: baza + migracje + seed + next dev (Ctrl+C zatrzymuje też bazę)
npm run ops:device-shots -- --auth premium --paths / /watch/local-hero /watch/jj     # terminal 2
```

Wynik: `.claude/device-shots/<data>/<strona>/<urządzenie>-<silnik>-{fold,full}.png` (fold = widoczna część, full = cała strona), `summary.json` oraz `contact-sheet-<strona>.png` (wszystkie urządzenia na jednym obrazie). Folder jest w `.gitignore`.

W Git Bash ścieżka `/` jest przepisywana przez MSYS na `C:/Program Files/Git/`. Użyj PowerShella albo `MSYS_NO_PATHCONV=1`; skrypt wykrywa ten błąd i podpowiada.

### Strony publiczne produkcji (bez logowania)

```bash
npm run ops:device-shots -- --base https://www.pawelperfect.com --paths / /regulamin
```

`--auth` działa wyłącznie z adresem lokalnym (skrypt odmawia innego): zasiane konta istnieją tylko w lokalnej bazie.

## Macierz urządzeń (światły motyw wszędzie)

| id | urządzenie | silnik |
| --- | --- | --- |
| `iphone-se` | iPhone SE 320x568 (najmniejszy ekran) | WebKit |
| `iphone-7-ios15` | 375x667, user agent iOS 15 Safari | WebKit |
| `iphone-15` | iPhone 15 | WebKit |
| `ipad` | iPad (gen 7) | WebKit |
| `pixel-7` | Pixel 7 | Chromium |
| `desktop-1366` | 1366x768 | Chromium, Firefox, WebKit |
| `desktop-1920` | 1920x1080 | Chromium |

Opcje: `--devices id1,id2`, `--engines webkit,chromium,firefox`, `--out DIR`, `--settle MS`, `--strict` (błędy konsoli też kończą kodem 1), `--keep-gate` (nie pomijaj ekranu „Follow the white rabbit”; domyślnie jest pomijany przez `sessionStorage`), `--no-sheet`. Kod wyjścia jest różny od zera, gdy wystąpi nieobsłużony błąd strony (`pageerror`) albo urządzenie nie dało się załadować. Znaczek deweloperski Next jest na zrzutach ukryty.

## Test dymny na macierzy urządzeń (Playwright, lokalnie)

`npm run test:e2e:device` uruchamia krótką ścieżkę dymną (`tests/e2e/device/*.spec.ts`, konfiguracja `playwright.device.config.ts`) na przeglądarkach, które instaluje `npm run ops:device-shots:install`. To pozycja R5 z [DEVICE-SUPPORT-POLICY.md](DEVICE-SUPPORT-POLICY.md); **nie** należy do `npm test` (vitest) ani do domyślnego `npm run e2e`, i **nie** działa jeszcze w CI (to będzie R6).

```bash
npm run dev:local-premium        # terminal 1: baza + seed + next dev na http://localhost:3000 (zostaw działające)
npm run test:e2e:device          # terminal 2: cała macierz
npm run test:e2e:device -- --project=webkit-iphone-7-ios15      # jedno urządzenie
npm run test:e2e:device -- -g "tip gate"                        # jeden scenariusz
```

Test niczego nie uruchamia sam: oczekuje działającej aplikacji lokalnej (inny adres loopback: `E2E_DEVICE_BASE_URL`; inny host jest odrzucany, bo zasiane konta istnieją tylko lokalnie). Przed testami `global-setup.ts` loguje zasiane konta `premium` i `user` przez ten sam pomocnik co `device-shots` (`scripts/dev/playwright-login.mjs`; stan w `.local-dev/e2e-device-auth-*.json`) i rozgrzewa trasy, żeby zimna kompilacja `next dev` nie wpadła w środek testu. `E2E_DEVICE_WORKERS` zmienia liczbę równoległych procesów (domyślnie 2).

| projekt | silnik i rozmiar |
| --- | --- |
| `chromium-desktop` | Desktop Chrome |
| `firefox-desktop` | Desktop Firefox |
| `webkit-iphone-13` | WebKit, iPhone 13 |
| `webkit-iphone-7-ios15` | WebKit 375x667 z user agentem iOS 15 (to NIE prawdziwy iOS 15, patrz niżej) |
| `chromium-pixel-7` | Chromium, Pixel 7 |
| `firefox-desktop` | tylko z `E2E_DEVICE_FIREFOX=1` (na części maszyn, np. Windows z kontem administratora, Firefox się nie uruchamia: `spawn UNKNOWN`) |

Scenariusze na każdym projekcie: strona główna ładuje się bez błędów strony i błędów konsoli, jest playlista; strona filmu `/watch/local-hero`; karta Bramki napiwkowej jest widoczna dla zasianego użytkownika Premium (pole kwoty, przycisk, kliknięcie przy wyłączonych napiwkach pokazuje spokojną informację i nic nie startuje), a nie istnieje dla gościa i dla zwykłego użytkownika; okno logowania otwiera się z polami e-mail i hasło; checkout Premium na `/premium` przechodzi z kroku planu do kroku metody płatności, a jego przyciski mieszczą się w ekranie; brak poziomego przewijania dokumentu przy 320 i 375 px na stronie głównej, filmie, ofercie Premium (oraz na filmie z kartą napiwkową). Poniżej `lg` playlista i karta są w zakładce „Filmy”: test ją otwiera.

Znane artefakty seeda (miniatury: błąd 500 optymalizatora obrazów, brak nośnika wideo, ostrzeżenie Reacta w dev) są na liście ignorowanych w `tests/e2e/device/support/fixtures.ts`; każdy inny błąd konsoli albo `pageerror` kończy test porażką. Przy porażce ślad i zrzut trafiają do `.local-dev/e2e-device-results/` (poza gitem); `npx playwright show-trace <trace.zip>`.

Czas zależy głównie od `next dev` (kompilacja w trakcie pracy): na serwerze produkcyjnym (`next build` + `next start` na lokalnej bazie, `E2E_DEVICE_BASE_URL`) macierz jest wielokrotnie szybsza.

## Uczciwe ograniczenie: to NIE jest prawdziwy iOS 15

Playwright WebKit na Windowsie to nowoczesny silnik WebKit, nie Safari z iOS 15. „iPhone 7 / iOS 15” to rozmiar 375x667 z nagłówkiem user agent iOS 15, bez prawdziwego silnika, dotyku, czcionek systemowych ani GPU. Zrzuty pokazują układ strony na tych rozmiarach i pomagają złapać błędy renderowania w WebKit; nie odtwarzają braków Safari 15. Dlatego te braki pilnują kontrole statyczne, które już istnieją w repo:

| ryzyko w Safari/iOS 15 | co pilnuje |
| --- | --- |
| wszystko naraz: lookbehind, bloki `static {}`, `color-mix()`, `cqi`, nowsza składnia JS/CSS w ZBUDOWANYM wyniku | `npm run ops:ios15-check` ([IOS15-COMPAT-CHECK.md](IOS15-COMPAT-CHECK.md)): skan `.next` po buildzie, to główna siatka bezpieczeństwa |
| regex lookbehind `(?<=`, `(?<!` (Safari < 16.4 odrzuca CAŁY skrypt) | reguła ESLint `no-restricted-syntax` w `eslint.config.mjs` (błąd w `app`, `lib`, `components`, `hooks`) |
| `color-mix()` (Safari < 16.2) | testy `tests/unit/css-color-mix-fallbacks.test.ts`, `tests/unit/cm-static-fallbacks.test.ts`, `tests/unit/tailwind-opacity-fallbacks.test.ts` |
| cel transpilacji | `browserslist` w `package.json` (`safari >= 15.4`, `ios_saf >= 15.4`) |

Skan buildu nie zastępuje prawdziwego urządzenia (nie widzi dotyku, czcionek ani zachowania w runtime), dlatego jest lista kontrolna niżej.

## Lokalne środowisko: jak działa

- Baza: PostgreSQL 17 z paczki `embedded-postgres`, instalowanej przy pierwszym uruchomieniu do `.local-dev/tools` (poza `package.json` i lockfile: nie zmienia CI, obrazu produkcyjnego ani zależności produkcyjnych). Dane w `.local-dev/pgdata`, port 54329, tylko `127.0.0.1`.
- Serwer Postgresa startuje przez `pg_ctl`, bo `postgres.exe` odmawia pracy bezpośrednio z konta administratora Windows (`pg_ctl` sam obniża uprawnienia).
- Polecenie: tworzy `.env.local` z `.env.local.example` (jeśli brak), startuje bazę, `prisma migrate deploy`, seed (`scripts/dev/seed-local-premium.ts`), `next dev`. `--db-only` startuje tylko bazę, `--stop` zatrzymuje bazę po awarii. `LOCAL_NEXT_ARGS` w `.env.local` dodaje argumenty do `next dev` (np. `--webpack`, gdy `node_modules` jest dowiązaniem spoza repo, a Turbopack go nie rozpoznaje).
- Bezpieczeństwo: polecenie odmawia, gdy `DATABASE_URL` nie wskazuje na localhost albo klucz Stripe wygląda na produkcyjny; seed ma tę samą blokadę. Procesy potomne dostają wartości z `.env.local`, więc zmienna wyeksportowana w powłoce nie trafi do aplikacji.
- Brak wychodzącej poczty: `RESEND_API_KEY` celowo nie jest ustawiony (wysyłka kończy się błędem „missing”), `NEW_USER_NOTIFY_EMAIL=off`. Stripe: fałszywe klucze `sk_test_...`, a `PREMIUM_PASS_PAYMENTS=demo` to symulowana płatność bez pieniędzy. Brak Google i Turnstile.
- Konta (hasło testowe `LOCAL_TEST_PASSWORD` jest wygenerowane i leży tylko w `.env.local.example`/`.env.local`): `admin@local.test` (ADMIN, właściciel kanału), `user@local.test` (zalogowany, bez Premium), `premium@local.test` (Premium aktywne 30 dni od startu seeda; każde uruchomienie odnawia). Premium to wiersz `xp.premium_pass:<id>` w `AppSetting` ([patron-zone](../architecture/patron-zone.md)); filmy Premium to slugi `jj` i `test-transkodowania`.
- Karta Bramki napiwkowej jest pokazywana użytkownikowi Premium także przy wyłączonych napiwkach (`lib/payments/tips-availability.ts`), więc `TIPS_ENABLED` zostaje puste: to dokładnie stan produkcji.
- Logowanie dla Playwrighta: `node scripts/dev/playwright-login.mjs --role premium|user|admin` loguje zasiane konto przez `POST /api/auth/sign-in/email` Better Auth i zapisuje stan w `.local-dev/auth-<rola>.json`. `device-shots.mjs --auth <rola>` robi to sam. Hasło nigdy nie jest wypisywane.

### Znane ograniczenia środowiska lokalnego

- Filmy w seedzie nie mają prawdziwego nośnika (brak HLS/R2): sprawdzasz układ strony, nie odtwarzanie.
- Miniatury w seedzie wskazują na `/wuthering.jpg` przez `/api/videos/<id>/thumbnail` (przekierowanie 307). Optymalizator obrazów Next odpowiada na to błędem 500 („internal response is invalid”), więc miniatury w siatce mogą być puste, a zrzuty zgłaszają te żądania jako ostrzeżenia. To artefakt seeda, nie błąd strony.
- W trybie deweloperskim Next zdarza się ostrzeżenie Reacta „state update on a component that hasn't mounted yet” w konsoli; jest to ostrzeżenie, nie błąd strony.
- Na Linuksie/macOS polecenie powinno działać tak samo (paczka ma binaria na te systemy), ale było sprawdzone tylko na Windows 10. Przy problemach: własny Postgres 17 i `DATABASE_URL` w `.env.local`.

## Skaner przepełnień tekstu na wąskich ekranach

`scripts/ops/overflow-scan.mjs` ładuje strony lokalnej aplikacji na szerokościach telefonów (domyślnie 280, 320, 360, 375, 390 px) w WebKit i Chromium, w 8 językach (prefiks adresu `/en`, `/de`, ...; polski bez prefiksu), jako gość, użytkownik Premium i admin. Zgłasza:

- `page`: dokument jest szerszy niż ekran (poziome przewijanie),
- `bleed`: widoczny element wystaje poza ekran, a żaden rodzic go nie przycina,
- `clip`: tekst jest obcięty (element wystaje poza rodzica z `overflow: hidden` albo tekst przycisku jest szerszy niż jego pudełko),
- `small`: kontrolka z `white-space: nowrap` jest węższa niż jej tekst.

Po załadowaniu strony skaner klika też menu, okna i przyciski Premium/wsparcia (do `--max-probes` na stronę) i skanuje ponownie. Wynik jest pogrupowany po defektach (rodzaj, selektor, tekst), więc zestawienia przed/po da się porównać.

```
npm run dev:local-premium                       # w drugim terminalu
node scripts/ops/overflow-scan.mjs              # pełna macierz (długo: 5 szerokości x 2 silniki x 8 języków x 3 sesje x ścieżki)
node scripts/ops/overflow-scan.mjs --widths 280,375 --langs pl,de --auth none --engines chromium --paths / /watch/jj
node scripts/ops/overflow-scan.mjs --shots      # małe JPEG-i przypadków z błędem w .claude/overflow-scan/<czas>
```

Opcje: `--base` (tylko localhost), `--widths`, `--engines`, `--langs`, `--auth none,premium,admin`, `--paths`, `--no-probe`, `--max-probes`, `--settle`, `--out`, `--json PLIK`. Kod wyjścia 1, gdy coś znaleziono. W Git Bashu użyj `MSYS_NO_PATHCONV=1`. Pełna macierz w trybie deweloperskim jest wolna i pamięciożerna (jeden proces naraz, ok. 8 GB RAM wystarcza); zimny `next dev` kompiluje każdą trasę przy pierwszym wejściu, dlatego skaner najpierw „rozgrzewa" wszystkie adresy.

Uczciwe ograniczenie jak wyżej: WebKit z Playwrighta na Windows to nie prawdziwy iOS Safari (układ tak, braki funkcji Safari 15 nie). Skaner nie widzi tekstu przyciętego przez `text-overflow: ellipsis` (to zamierzone skracanie), elementów w przewijanych kontenerach ani stanów, których nie da się otworzyć kliknięciem bez danych (np. prawdziwa płatność).

## Lista kontrolna: prawdziwy iPhone 7 / BrowserStack

Emulacja nie zastąpi prawdziwego urządzenia. Dla iPhone 7 (iOS 15) w BrowserStack albo na fizycznym telefonie, na stronie testowej lub publicznej (nie na koncie z prawdziwymi pieniędzmi):

1. Strona główna ładuje się do końca (nie zostaje na ekranie wejścia „Follow the white rabbit” ani białym ekranie; to objaw odrzuconego skryptu), przycisk ENTER reaguje na dotyk.
2. Brak poziomego przewijania; nagłówek i dolny pasek nie zasłaniają treści; pasek adresu Safari nie psuje wysokości ekranu.
3. Kolory: tła kart, przyciski i plakietki nie są przezroczyste ani czarne (objaw braku `color-mix`), tekst czytelny.
4. Obwódka awatara twórcy (komentarz twórcy, nagłówek kanału) jest okrągła i ma właściwy kolor, bez „ucięcia”.
5. Playlista pod odtwarzaczem: przewija się, pozycje klikalne, miniatury widoczne, aktualny film wyróżniony.
6. Karta Bramki napiwkowej (konto Premium): widoczna pod playlistą, pole kwoty przyjmuje cyfry, klawiatura nie zasłania przycisku, kliknięcie przy wyłączonych napiwkach pokazuje spokojną informację i nic nie startuje.
7. Film Premium bez Premium: kłódka i oferta; z Premium: odtwarzacz.
8. Logowanie i rejestracja: okno otwiera się, pola działają z autouzupełnianiem, zgoda na regulamin klikalna.
9. Checkout Premium (wersja demo/testowa): okno płatności otwiera się, pola kwoty/metody i zgody są klikalne, przyciski nie wychodzą poza ekran; żadnej prawdziwej karty.
10. Konsola (Web Inspector przez Maca albo BrowserStack DevTools): brak `SyntaxError` przy ładowaniu skryptów.

Znalezioną usterkę zapisz z modelem urządzenia, wersją iOS i zrzutem; naprawę poprzedź testem statycznym, jeśli da się ją wykryć bez urządzenia.
