# Wsparcie urządzeń i przeglądarek: polityka stała

**Stan: 2026-12-23 (decyzje właściciela przyjęte). Dokument decyzyjny i plan, nie opis wdrożenia.** Poza tym dokumentem ten PR niczego nie zmienia w kodzie ani na produkcji.
Cel właściciela (decyzja 2026-12-22): *strona ma działać świetnie na wszystkim, co się da; AI ma móc to sprawdzić; widzowie z całego świata mają być
zadowoleni nawet na lodówce zamiast telefonu; zaplanować to tak, żeby nigdy więcej o tym nie myśleć.* Drugi telefon właściciela to iPhone 7 (iOS 15.8).

Narzędzia, do których ten dokument się odwołuje, są już na `main`: zrzuty ekranu Playwright na macierzy urządzeń i lokalne środowisko z kontem Premium
([DEVICE-TESTING.md](DEVICE-TESTING.md), `npm run ops:device-shots`) oraz statyczna kontrola zbudowanej strony pod Safari/iOS 15.4
([IOS15-COMPAT-CHECK.md](IOS15-COMPAT-CHECK.md), `npm run ops:ios15-check`).

## Decyzje właściciela (2026-12-23)

Właściciel odpowiedział **TAK** na decyzje 1, 2, 3 i 5 oraz **NIE TERAZ** na decyzję 4 (propozycje z 2026-12-22). Plan w §5 jest do nich dopasowany.

1. **Podłoga Poziomu 2** jak w tabeli z §1.2 (Safari/iOS 15.4, Chrome 100, Firefox 115; telewizory ≤ 2023 jako Poziom 3) oraz **przegląd co kwartał** (§3.5).
2. **Prawdziwe urządzenia w chmurze:** start na darmowym planie LambdaTest, potem do ok. 250 USD za miesiąc „serii” raz na kwartał. Konto i klucz (sekret repozytorium) zakłada właściciel; Claude nie zakłada kont.
3. **Minuty GitHub Actions:** filtr ścieżek na PR, ciężkie testy nocne tylko po zmianach na `main`; **limit wydatków GitHub Actions 10 USD ustawia właściciel** (Settings → Billing).
4. **Rezerwowy plik MP4: NIE TERAZ** (zgodnie z rekomendacją). Wrócić do tematu, gdy telemetria silnika (R9) pokaże **≥ 0,5 % nieudanych startów odtwarzania**. Do tego czasu §4.17 w `CLAUDE.md` bez zmian, a R13 jest odłożone i wyjęte z kolejki.
5. **Telemetria silnika: TAK**, z warunkami: wpis w Polityce prywatności przed wdrożeniem i ostrożny projekt (tylko rodzina silnika + przedział wersji, **bez User-Agenta i bez identyfikatorów**; szczegóły przy R9).

Źródła: linki w tekście, data dostępu **2026-12-22**, chyba że napisano inaczej. Liczby udziałów liczone lokalnie pochodzą z `caniuse-lite` 1.0.30001810 z
repozytorium (`npx browserslist --coverage`, także `in PL`). Co jest wnioskiem, a co zmierzonym faktem, jest zaznaczone; czego nie udało się sprawdzić, jest w §7.

## 1. Poziomy wsparcia

### 1.1 Skąd te progi (dane, nie nastrój)

| Fakt | Źródło |
|---|---|
| Next.js 16 wspiera domyślnie Chrome/Edge/Firefox 111+ i Safari 16.4+ (domyślny browserslist: `chrome 111, edge 111, firefox 111, safari 16.4`); wstrzykuje tylko polyfille `fetch`, `URL`, `Object.assign` i tylko tym przeglądarkom, które ich potrzebują; resztę trzeba dodać samemu (`instrumentation-client`). | [Next.js: Supported Browsers](https://nextjs.org/docs/architecture/supported-browsers) (strona z 2026-07-28) |
| Tailwind CSS 4 deklaruje Chrome 111, Safari 16.4, Firefox 128. | [Tailwind: Compatibility](https://tailwindcss.com/docs/compatibility) |
| **Pomiar w repo:** `@tailwindcss/node` 4.3.0 ma **na stałe** wpisane cele Lightning CSS: Safari/iOS 16.4, Chrome 111, Firefox 128 (plik `node_modules/@tailwindcss/node/dist/index.js`). `browserslist` z `package.json` **nie zmienia** CSS-a od Tailwinda; wpływa na transpilację JS i na CSS spoza Tailwinda. Tailwind sam dodaje awaryjnie `color-mix(in srgb …)` przed wersją `oklab`, a dla Safari < 16.4 blok `@supports` zastępujący `@property`. | próba kompilacji lokalnie 2026-12-22 |
| Sam szkielet warstw (`@layer`) wymaga Chrome/Edge 99, Safari 15.4, Firefox 97. To jest prawdziwa **twarda podłoga** każdej strony na Tailwindzie 4: starsze silniki dostają CSS bez warstw, czyli rozsypany układ (wiedza z caniuse, nie z osobnego testu). | caniuse (`CSSLayerBlockRule`) |
| iPhone 7 kończy na iOS 15.8 (silnik jak Safari 15.6). Ten telefon właściciela leży poniżej deklarowanego minimum Tailwinda (16.4), ale powyżej twardej podłogi `@layer` (15.4). | właściciel; wnioskowanie |
| Udziały (caniuse-lite z repo, % ruchu sklasyfikowanego): iOS Safari < 15.4: **0,3 %** globalnie, **0,2 %** w Polsce; Chrome/Android Chrome < 100: **0,7 %** / **0,2 %**; Samsung Internet: **1,4 %** / **1,6 %**; Opera Mini: **0,0 %**; KaiOS: ok. 0 %; UC Browser: **0,7 %** / 0,1 %. | `npx browserslist --coverage` |
| Polska, mobilnie, listopad 2026: Chrome 67,3 %, Safari 24,5 %, Samsung Internet 3,8 %, Opera 1,9 %, Firefox 0,9 %, Yandex 0,7 %. | [StatCounter, PL mobile](https://gs.statcounter.com/browser-market-share/mobile/poland) |
| iOS na świecie, listopad 2026 (sześć najwyższych pozycji): 26.6 (26,4 %), 27.2 (20,6 %), 27.0 (15,0 %), 18.7 (9,7 %), 26.5 (6,1 %), 18.6 (2,3 %). StatCounter ostrzega, że anty-fingerprinting Safari fałszuje numery (26.2 widoczne jako 18.7), więc udziałów iOS 15/16 **nie da się z niego wiarygodnie odczytać**; stąd caniuse-lite. | [StatCounter, iOS worldwide](https://gs.statcounter.com/ios-version-market-share/mobile-tablet/worldwide) |
| iPhone bez MSE przed iOS 17.1 (tam tylko `ManagedMediaSource`); hls.js uruchamia się na iPhonie dopiero od 17.1, wcześniej gra natywny HLS Safari. | [hls.js (README)](https://github.com/video-dev/hls.js/), [WebKit: Safari 17.1](https://webkit.org/blog/14735/) |

### 1.2 Trzy poziomy

Udział poziomów w ruchu (z `caniuse-lite`, **znormalizowany** do całego sklasyfikowanego ruchu): Poziom 1 ok. **94 %** świata, **95 %** Polski; Poziomy 1+2 razem
ok. **96,8 %** świata, **98,4 %** Polski (Europa: 94,3 % i 97,2 %). Poziom 3 to więc 1,6–3 % ruchu, w którym są też wszystkie telewizory sprzed 2024 i lodówki. To są dane przeglądarkowe z
caniuse, **nie nasza publiczność** (nasza telemetria nie zapisuje silnika, patrz R9 w §5).

| | **Poziom 1: pełny komfort** | **Poziom 2: działa poprawnie** | **Poziom 3: łagodne pogorszenie** |
|---|---|---|---|
| Chrome / Edge / Opera (Chromium), także Android | ≥ 111 (Opera ≥ 97) | ≥ 100 | starsze lub nieznane |
| Firefox | ≥ 128 | ≥ 115 (ESR; deklaracja bez automatu, §7) | starsze |
| Safari macOS / iOS / iPadOS | ≥ 16.4 | **≥ 15.4** (iPhone 7 = 15.8) | starsze |
| Samsung Internet | ≥ 22 (= Chromium 111) | ≥ 18 | starsze |
| Telewizory (silnik) | Samsung 2025+ (M120), LG 2025+ (120) | Samsung 2024 (M108), LG 2024 (108) | wszystko starsze (patrz 1.3) |
| Co gwarantujemy | wszystkie funkcje i animacje, zgodność wizualna z projektem, budżety wydajności, dostępność WCAG 2.2 AA | wszystkie **ścieżki funkcjonalne** (przeglądanie, logowanie, oglądanie, płatność) działają; układ nie jest zepsuty; zero błędów JS w konsoli. Wolno: prostsze cienie, gradienty, rozmycia, mniej animacji, inne czcionki | treść jest czytelna, **nigdy biały ekran ani wieczny spinner**; jasny komunikat „ta przeglądarka jest za stara, otwórz na telefonie”; wideo na ile się da; logowanie i płatność **bez gwarancji** (patrz 1.5) |
| Jak sprawdzamy | Playwright (Chromium, WebKit, Firefox) w CI, axe, Lighthouse, regresja wizualna | statyczna kontrola zgodności (iOS 15), Chromium z CPU 6x, ręczny test na iPhonie 7, okresowo prawdziwe urządzenia w chmurze | testy z wyłączonym JS i z podstawionym brakiem MSE, ręczne oględziny |

**Podłogę Poziomu 2 wyznaczają trzy rzeczy:** (a) iPhone 7 właściciela (iOS 15.8) wymusza Safari ≥ 15.4 (nie podnosimy, dopóki ten telefon jest w użyciu), (b) `@layer` w Tailwindzie wymaga Chrome 99/Safari 15.4,
(c) poniżej Chrome 100 mamy 0,7 % ruchu globalnie i 0,2 % w Polsce, więc obniżanie podłogi niżej kosztuje dużo (spłaszczanie warstw CSS), a daje mało. Pomiar, czy iOS 15 naprawdę działa mimo celu 16.4 w Tailwindzie, robi osobna
statyczna kontrola zgodności z iOS 15 ([IOS15-COMPAT-CHECK.md](IOS15-COMPAT-CHECK.md)); jeśli pokaże twardy błąd, wchodzi R4 (§5).

### 1.3 Klasy urządzeń

| Klasa | Poziom | Silnik / wersje | Uwagi |
|---|---|---|---|
| iPhone/iPad z iOS 16.4 i nowszym (Safari, Chrome iOS, Firefox iOS, Edge iOS) | 1 | WebKit (każda przeglądarka na iOS używa WebKit) | iOS ≥ 17.1: hls.js przez MMS; 16.4–17.0: natywny HLS |
| iPhone 7/8/X, iPad Air 2 i podobne na iOS 15.x | 2 | WebKit 15.4–15.6 | natywny HLS; brak MSE; Tailwind poniżej deklarowanego minimum, patrz kontrola iOS 15. **Telefon właściciela.** |
| Android, Chrome/WebView ≥ 111 | 1 | Blink | WebView aktualizuje się przez Sklep Play razem z Chrome |
| Android, Chrome 100–110, Samsung Internet 18–21 | 2 | Blink | brak `color-mix` natywnie: działają zapasowe wartości Tailwinda |
| Android < 100 (stare telefony, UC Browser, nieaktualne WebView) | 3 | Blink 53–99 | UC Browser 0,7 % świata, 0,1 % PL; część UC ma silnik poniżej progu `@layer` |
| Komputery: Chrome/Edge ≥ 111, Firefox ≥ 128, Safari ≥ 16.4 | 1 | | automaty Playwright obejmują Chromium, Firefox, WebKit |
| Komputery: Chrome ≥ 100, Firefox ≥ 115, Safari 15.4–16.3 | 2 | | |
| Samsung Smart TV 2025–2026 (Tizen 9–10) | 1 silnik, układ: 2 | Chromium M120 / M130 ([Samsung, tabela silników](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)) | sterowanie pilotem, nie dotykiem: układ „10 stóp” nie jest testowany automatem |
| Samsung 2024 (Tizen 8) | 2 | M108 | |
| Samsung 2023 i starsze (Tizen ≤ 7: M94, M85, M76, M69, M63…) | **3** | M94 i niżej, poniżej `@layer` 99 | duża baza zainstalowana; decyzja 1 (TAK) |
| LG webOS 25–26 | 1 silnik, układ: 2 | Chromium 120 / 132 ([LG, silniki webOS](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)) | |
| LG webOS 24 | 2 | 108 | |
| LG webOS 23 i starsze (94, 87, 79, 68, 53) | **3** | | LG zastrzega, że parowanie rok-wersja nie jest ścisłe ([forum LG](https://forum.webostv.developer.lge.com/t/are-the-documented-model-year-web-os-version-couplings-reliable/8552)) |
| Android TV / Google TV, Fire TV (Silk, Amazon WebView) | 2 gdy WebView ≥ 100, inaczej 3 | silnik zależy od wersji WebView; Amazon: własny build Chromium dla Fire TV ([dokumentacja Amazon](https://developer.amazon.com/docs/fire-tv/web-hybrid-app-faq.html)); numerów wersji **nie znaleziono** | do sprawdzenia na urządzeniu (nagłówek User-Agent) |
| Hisense VIDAA | 3 do odwołania | numeru silnika nie znaleziono w źródłach publicznych | |
| **Lodówka Samsung Family Hub** | **3 do odwołania** | publiczna dokumentacja nie podaje silnika przeglądarki; Family Hub działa na Tizen (modele z Tizen 4.0 itd.); jeśli silnik odpowiada telewizorom Tizen 4.0, to Chromium M56 (**wnioskowanie, nie fakt**) ([forum Samsung](https://forum.developer.samsung.com/t/familyhub-on-regfrigerator/20976)) | zero gwarancji wideo; priorytetem jest komunikat zamiast pustego ekranu (R7) i zebranie User-Agenta z prawdziwej lodówki |
| Xbox (Edge, Chromium), PlayStation, Nintendo Switch | Xbox 2 (zakładając aktualny Edge), PlayStation i Switch **3** | PS5 ma ukrytą, uproszczoną przeglądarkę; Switch nie ma ogólnej ([PushSquare](https://pushsquare.com/news/2020/11/ps5_doesnt_have_a_web_browser), [OSNews](https://www.osnews.com/story/145282/web-browsers-on-video-game-consoles/)) | niski priorytet; źródła są słabe |
| Telefony z klawiszami: KaiOS 2.5 (Gecko 48), KaiOS 3.0 (Gecko 84) | **3** | [KaiOS: SFP 3.0](https://developer.kaiostech.com/docs/sfp-3.0/introduction/overview) | udział w ruchu praktycznie 0 %; Gecko 84 nie zna `@layer` (Firefox 97) |
| Opera Mini (tryb Extreme), przeglądarki proxy | **3** | renderowanie po stronie serwera, bez JS | udział 0,0 %; zadziała tylko baza bez JS (R7) |
| Wbudowane przeglądarki (Instagram, Facebook, TikTok, Messenger, Gmail) | 1–2 (jak system) | iOS: zawsze WKWebView systemu, więc silnik = wersja iOS; Android: systemowe WebView = Chrome | **wideo często wymusza pełny ekran, PiP i `fullscreen` zależą od aplikacji** (opis ogólny: [Apple WWDC22 10049](https://developer.apple.com/videos/play/wwdc2022-10049), [Chromium: WebView fullscreen](https://chromium.googlesource.com/codesearch/chromium/src/+/HEAD/android_webview/docs/full-screen.md)); logowanie przez Google bywa tam zablokowane przez Google. Test: ręcznie, raz na kwartał |

### 1.4 Proponowana zmiana `browserslist` (NIE zastosowana w tym PR)

Dziś w `package.json`: `chrome >= 111, edge >= 111, firefox >= 128, safari >= 15.4, ios_saf >= 15.4`. Brakuje `and_chr`, `and_ff`, `samsung`, `opera`, więc ich wersje nie
są jawnie objęte; z drugiej strony `firefox >= 128` jest ostrzejsze niż Poziom 2. Propozycja, spójna z tabelą wyżej:

```json
"browserslist": [
  "chrome >= 100", "and_chr >= 100", "edge >= 100", "opera >= 86",
  "firefox >= 115", "and_ff >= 115",
  "safari >= 15.4", "ios_saf >= 15.4",
  "samsung >= 18"
]
```

Skutki, które trzeba zmierzyć przed wdrożeniem (R1): (1) cel transpilacji JS spada z Chrome 111 na 100 i z Firefox 128 na 115, więc bundle może urosnąć o kilka procent (nieznane, do zmierzenia `next build` przed/po);
(2) CSS Tailwinda **się nie zmieni** (cele zaszyte, patrz 1.1); (3) globalny zasięg deklaracji rośnie z ok. 94,5 % do 96,8 % ruchu sklasyfikowanego (Polska: 95,5 % do 98,4 %); (4) deklaracja w `package.json` musi się zgadzać z tabelą
w tym dokumencie, więc R3 dodaje test, który to pilnuje. **Nie obniżać `ios_saf` poniżej 15.4**, bo poniżej `@layer` nie działa.

### 1.5 Zewnętrzne skrypty mają własne progi

Logowanie (Google, Turnstile) i płatność (Stripe.js, Stripe Checkout) ładują cudze skrypty. Ich listy wspieranych przeglądarek **nie zostały tu sprawdzone**; gwarancja Poziomu 2 dla logowania i płatności jest
warunkowa, dopóki R11 (prawdziwe urządzenia) nie przejdzie ścieżki do ekranu Stripe w trybie testowym. Na Poziomie 3 nie obiecujemy ani logowania, ani płatności.

## 2. Odtwarzanie wideo: drabina awaryjna

| Szczebel | Co to znaczy | Stan w repo (2026-12-22) |
|---|---|---|
| 1. HLS natywny | Safari/iOS/iPadOS odtwarza `.m3u8` bez JS. **Jedyna droga na iPhone przed iOS 17.1** | jest: Vidstack wybiera natywny HLS, gdy przeglądarka go zna (`canPlayType`); komentarz w `app/components/VideoPlayer.tsx` opisuje, że Chrome też mówi „maybe”, więc element startuje bez `preload` |
| 2. hls.js / MSE | Chrome, Edge, Firefox, Android, telewizory z MSE; iOS ≥ 17.1 przez `ManagedMediaSource` | jest: `hls.js` 1.7.3, wariant `light`, własny chunk, przypięty w lockfile (`app/components/player/self-hls.ts`) |
| 3. Niższa rendycja | wolne łącze lub słaby procesor schodzi na mniejszy poziom | jest: drabina 1080p/720p/540p/360p/234p (`scripts/hls/encode-hls.mjs`, najniższa ok. 0,35 Mb/s wideo), szacunek startowy z Network Information API i podłoga 600 kb/s, ABR z hls.js |
| 4. Bezpośredni MP4 | plik progresywny dla silników bez MSE i bez natywnego HLS | **brak**, i to świadomie: `CLAUDE.md` §4.17 mówi, że jedynym źródłem jest własny HLS, a „surowe pliki” nigdy nie są odtwarzane. Odłożone (decyzja 4: NIE TERAZ, 2026-12-23); wróć, gdy telemetria pokaże ≥ 0,5 % nieudanych startów (R13, warunkowe) |
| 5. Plakat + komunikat | wideo nie ruszy, ale strona mówi dlaczego i nie jest pusta | częściowo: `PlayerErrorOverlay` (`NO_PLAYBACK_PLAN`, `NO_PLAYBACK_URL`, `UNSUPPORTED_SOURCE`, `MEDIA_LOAD_FAILED`), po błędzie krytycznym jedno przeładowanie ze świeżym tokenem, okładka zostaje po 15 s, błędy lecą do telemetrii (`errorCode` w beaconie) |

**Luki:** (a) brak rozróżnienia „ta przeglądarka nie umie” od „sieć padła” w komunikacie; (b) brak szczebla 4; (c) telemetria nie zapisuje silnika/klasy urządzenia, więc nie wiemy, ile osób trafia na szczebel 5;
(d) ścieżka bez MSE (iPhone < 17.1) nie ma testu automatycznego: Playwright WebKit na Linuksie to nie iPhone (patrz §7), a podstawienie braku `MediaSource` w Chromium tylko ją symuluje; (e) nic nie wykrywa
silnika poniżej progu `@layer` i nie pokazuje komunikatu (R7).

## 3. System weryfikacji

Zasada: **każdy poziom ma automat, który mówi „zielone/czerwone”, a człowiek (właściciel) robi tylko to, czego automat nie umie** (iPhone 7 w ręku, prawdziwa lodówka). Nic nie wymaga pamiętania: wszystko podpięte pod istniejące bramki
(`ci.yml`, `scripts/ops/local-ci.mjs`, odprawa).

### 3.1 Co gdzie biegnie

| Kiedy | Gdzie | Co | Czas |
|---|---|---|---|
| Każdy PR (stałe, szybkie) | `ci.yml` job `static` + lokalne CI | `eslint-plugin-compat` (API przeglądarkowe vs `browserslist`), test zgodności `browserslist` z tabelą z tego dokumentu, statyczna kontrola iOS 15 (gdy będzie szybka) | +10–40 s |
| Każdy PR zmieniający UI (filtr ścieżek: `app/**`, `components/**`, `*.css`, `lib/i18n/**`) | `ci.yml` nowy job `ui-smoke` (równolegle) | `next build` + Playwright: Chromium desktop 1280 i WebKit „iPhone 13” 390, 5 stron publicznych (dane demo), zero błędów konsoli, brak poziomego przewijania, axe, plakat/okładka wideo widoczna | 7–9 min **równolegle** do jobu `unit` (7–12 min), więc ściana zegara +0–1 min, minuty rozliczeniowe +8 |
| Co noc, tylko jeśli `main` się zmienił w ciągu doby | nowy `device-nightly.yml` (harmonogram) | pełna macierz Playwright (Chromium, WebKit, Firefox; telefon, tablet, komputer), Chromium z CPU 4x/6x i łączem „wolne 3G”, Lighthouse CI, regresja wizualna, testy bez JS i bez MSE | 12–15 min (nie blokuje PR) |
| Przed wydaniem zmiany UI | `node scripts/ops/local-ci.mjs` (nowa bramka `device`, parytet z `ci.yml` wymuszony przez `ci-parity`) oraz Definicja ukończenia (§3.6) | ten sam zestaw co `ui-smoke`, lokalnie | +5 min |
| Raz na kwartał i przed dużą zmianą odtwarzacza/CSS | `workflow_dispatch` `device-cloud.yml` | prawdziwe urządzenia w chmurze (3.4) + ręczny test na iPhonie 7 | 30–60 min |

Ważne ograniczenie budżetu: CI.md liczy typowy przebieg PR na 18–28 min z limitem 2000 min/mies. w planie Free (do potwierdzenia przez właściciela). `ui-smoke` dokłada ok. 8 min na PR zmieniający UI, nocny przebieg ok. 12–15 min, ale tylko
w dni ze zmianą: **+300–600 min/mies.** Jeśli limit zostanie przekroczony, nocny przebieg przenosimy na lokalną maszynę (zadanie harmonogramu uruchamiające bramkę `device`), a PR zostaje tylko z `ui-smoke` (decyzja 3).

### 3.2 Progi (dokładne, pierwsze wartości; trzymać w jednym pliku konfiguracyjnym)

| Kontrola | Próg „błąd” (czerwone) | Próg „ostrzeżenie” | Uwagi |
|---|---|---|---|
| Błędy w konsoli i nieobsłużone wyjątki | 0 (lista wyjątków w pliku, z datą wygaśnięcia) | | każda strona z zestawu |
| Poziome przewijanie przy 320, 360, 390, 768, 1280 px | `scrollWidth > innerWidth` | | |
| axe-core (tagi `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) | ≥ 1 naruszenie `serious` lub `critical` | `moderate`, reguły `best-practice` | [Playwright: testy dostępności](https://playwright.dev/docs/accessibility-testing): automat nie wykrywa wszystkiego, zielony axe to dolna granica, nie dowód zgodności |
| Rozmiar celu dotyku | < 24×24 px (WCAG 2.2, reguła `target-size`) | < 44×44 px na telefonie | |
| Lighthouse mobile (domyślny profil: 150 ms RTT, 1638 kb/s, CPU 4x; [Lighthouse: throttling](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md)), 3 przebiegi, mediana | LCP > 4,0 s; TBT > 600 ms; CLS > 0,1; wynik wydajności < 0,70; dostępność < 0,95 | LCP > 2,5 s; TBT > 300 ms; wynik < 0,85; best-practices < 0,90 | **wartości startowe**: po pierwszym pomiarze (R8) ustawić „błąd” = zmierzone − 5 pkt i podnosić (ratchet); `lighthouse:recommended` jako baza ([Lighthouse CI](https://web.dev/articles/lighthouse-ci)) |
| Rozmiar JS pierwszej trasy | > baza + 10 % | > baza + 5 % | baza zapisana w repo po pierwszym pomiarze |
| Przebieg ze słabym procesorem (CPU 6x) i łączem „wolne 3G” (400 kb/s, opóźnienie 2 s, predefiniowane w DevTools, z pamięci) | strona nie pokazuje treści ≤ 12 s lub pokazuje biały ekran | plakat wideo widoczny > 6 s | tylko Chromium (CDP: `Emulation.setCPUThrottlingRate`, `Network.emulateNetworkConditions`) |
| Regresja wizualna (`toHaveScreenshot`, animacje wyłączone, dynamiczne elementy zamaskowane) | różnica > 0,2 % pikseli (`maxDiffPixelRatio` 0,002) | | tylko Poziom 1: Chromium i WebKit, 2 szerokości × 5 stron ≈ 20 plików PNG, ok. 3 MB w repo; aktualizacja wzorców tylko etykietą `ui:baseline` |
| Bez JavaScript (strony treści: regulamin, polityka, o nas) | brak treści w HTML | | `<noscript>` z jednym zdaniem i linkiem; Poziom 3 |
| Ruch ograniczony (`prefers-reduced-motion: reduce`) | animacja > 0,01 s na stronach z zestawu | | w repo `prefers-reduced-motion` jest w 21 plikach, `forced-colors` w żadnym |
| Wymuszone kolory (`forced-colors: active`), powiększenie tekstu 200 %, `dir=rtl` | przycisk niewidoczny / ucięty tekst / rozsypany układ | | RTL tylko jako „gotowość”: 8 języków interfejsu jest dziś LTR ([I18N.md](I18N.md)); test RTL włączyć razem z pierwszym językiem RTL |

### 3.3 Kto dostaje alert i jak się to rozstrzyga

1. Czerwony `ui-smoke` na PR: blokuje scalenie; autor PR (agent) naprawia. Czerwony przebieg nocny: workflow tworzy lub aktualizuje **jedno** zgłoszenie GitHub z etykietą `device-nightly` (`gh issue`, uprawnienie
   `issues: write`), GitHub wysyła e-mail właścicielowi jako obserwatorowi repozytorium.
2. Odprawa ([DAILY-BRIEFING.md](DAILY-BRIEFING.md)) dostaje wiersz „urządzenia: ostatnia noc zielona/czerwona, otwarte zgłoszenia” (R10), więc właściciel dowiaduje się przy „co słychać?”, bez zaglądania w GitHub.
3. Triage (agent robi to sam, właściciel tylko zatwierdza wydanie): **P1** psuje Poziom 1 lub 2 (wideo nie startuje, strona pusta, nie da się zalogować/zapłacić): naprawa lub rollback tego samego dnia
   ([RELEASE-PROCESS.md](RELEASE-PROCESS.md)). **P2** regresja wydajności lub wizualna na Poziomie 1: w ciągu 7 dni. **P3** Poziom 3: do listy zaległości, nie blokuje.
4. Niestabilny test: dwa ponowienia w CI; test, który padł i przeszedł w tym samym przebiegu, dostaje etykietę `flaky` i ma 7 dni na naprawę, potem jest wyłączany jawnym `test.fixme` z datą (nigdy po cichu).

### 3.4 Prawdziwe urządzenia w chmurze

Automaty z 3.1 **nie zastąpią** prawdziwego iPhone’a: Playwright uruchamia własną kompilację WebKit, „bardzo bliską”, ale nie identyczną z Safari na iOS
([BrowserStack: Playwright i Safari](https://www.browserstack.com/guide/playwright-safari), źródło sprzedawcy). Dlatego:

| Usługa | Cena (dostęp 2026-12-22) | Uwagi dla jednoosobowego projektu |
|---|---|---|
| BrowserStack | Automate Desktop 99 USD/mies., Desktop & Mobile 175 USD/mies., Pro 225 USD/mies. za 1 równoległą sesję (rozliczenie roczne); Live: Freelancer 12,50 USD (rocznie) lub 19 USD (miesięcznie), 100 min, 1 użytkownik ([cennik](https://www.browserstack.com/pricing?product=app-automate)) | **Playwright na prawdziwym iOS Safari** od czerwca 2025 ([BrowserStack](https://www.browserstack.com/docs/automate/playwright/playwright-ios)): tylko SDK Node, bez `playwrightLogs`/`consoleLogs`/geolokalizacji. Live (ręczny) nie da się sterować przez AI; Automate tak (SDK + zmienne środowiskowe, wyniki przez REST). Cena miesięczna bez rabatu rocznego **nieopublikowana** na stronie |
| LambdaTest / TestMu AI | Real Device Plus Automation 249 USD/mies. (199 USD przy płatności rocznej, 2388 USD/rok) za sesję; plan darmowy: **100 minut na zawsze, 2 sesje równoległe**; Live na prawdziwych urządzeniach 49/39 USD ([cennik, aktualizacja 2026-12-16](https://www.testmuai.com/pricing.md)) | najlepszy **darmowy start** do sprawdzenia całego toru bez płacenia |
| Sauce Labs | ok. 199–209 USD/mies. Real Device Cloud, 39 Live, 149 Virtual; próba 28 dni / 60 min bez karty | ceny z agregatorów, nie z oficjalnej strony ([agregator zmian cen](https://pricingsaas.com/companies/saucelabs)); najsłabiej potwierdzone |
| AWS Device Farm | 0,17 USD/min prawdziwego urządzenia, 1000 min jednorazowo gratis; 250 USD/mies. za slot bez limitu; przeglądarki desktopowe 0,005 USD/min ([cennik](https://aws.amazon.com/device-farm/pricing/)) | nastawiony na aplikacje natywne; strony mobilne w przeglądarce **niepotwierdzone** |
| Firebase Test Lab | 5 USD/godz. fizycznego urządzenia (Blaze), darmowe 30 min/dzień; Spark 5 przebiegów/dzień ([cennik](https://firebase.google.com/docs/test-lab/usage-quotas-pricing)) | testy aplikacji Android; strona o stronach www/Chrome i iOS **milczy**: odrzucone |

**Plan (bez stałej subskrypcji):** (1) bez kosztu zweryfikować tor na darmowym planie LambdaTest (100 min); (2) potem **jeden miesiąc na kwartał** BrowserStack Automate Desktop & Mobile, 1 sesja, ok. **200–250 USD za miesiąc „serii”**, czyli
**ok. 800–1000 USD/rok, średnio 70–85 USD/mies.**; poza serią subskrypcja wygasa (szacunek, bo cena bez rabatu rocznego nie jest opublikowana). Przepływy do sprawdzenia na każdym urządzeniu: strona główna, strona filmu z 30 s odtwarzania (start < 5 s,
brak błędu), ekran logowania (bez prawdziwego logowania), okno płatności Stripe w trybie testowym, obrót ekranu, powiększenie tekstu. Zestaw urządzeń: iPhone iOS 16 (i 15, **jeśli** w ofercie; dostępność iOS 15 w chmurach nie była tu sprawdzona),
iPhone najnowszy, Pixel/Galaxy średniej klasy z Samsung Internet, Android 9–10 ze starym WebView. **Telewizory:** BrowserStack i LambdaTest nie oferowały ich w żadnym źródle, które sprawdziłem; zostają emulatory producentów
(Samsung Tizen Studio, LG webOS Simulator; ich dostępność i wierność **nie została tu sprawdzona**) oraz własny telewizor/lodówka właściciela z odczytem User-Agenta.

**Jak AI to uruchamia:** `gh workflow run device-cloud.yml -f suite=quarterly`, zadanie czyta `BROWSERSTACK_USERNAME` i `BROWSERSTACK_ACCESS_KEY` z sekretów GitHub, uruchamia testy Playwright przez SDK, a wynik (zielone/czerwone + linki do nagrań)
wraca przez `gh run view` i API usługi. Testuje wyłącznie **publiczne strony tylko do odczytu** na `www.pawelperfect.com` (noindex; bez logowania, bez płatności produkcyjnych); tunel do builda z PR to osobny, późniejszy krok.

**Co właściciel robi raz:** założyć konto w wybranej usłudze (Claude nigdy nie zakłada kont ani nie wpisuje haseł) i wkleić klucz jako sekret repozytorium (Settings → Secrets and variables → Actions).
Poza tym: **5 minut ręcznie na iPhonie 7 przed wydaniem zmiany odtwarzacza lub globalnego CSS**: agent przygotowuje link i listę (strona główna, film, obrót, powiększenie tekstu, komentarz), właściciel odpowiada „ok” lub opisuje, co jest nie tak.

### 3.5 Przegląd kwartalny (rytuał)

Terminy: pierwszy poniedziałek stycznia, kwietnia, lipca, października (pierwszy: **2027-01-04**). Wykonuje agent, właściciel zatwierdza wyniki.

1. `npx update-browserslist-db@latest`, potem przeliczyć zasięg Poziomów 1/2 (`npx browserslist --coverage=…`, także `in PL`), wpisać nowe liczby do §1.2.
2. Odświeżyć StatCounter (PL i świat), i **własną telemetrię** (R9), gdy będzie: udział klas silnika, odsetek nieudanych startów wideo.
3. Sprawdzić progi zależności: Next.js, React, Tailwind (cele Lightning CSS), hls.js, Playwright, Stripe.js, Turnstile; czy któraś podniosła minimum.
4. Odświeżyć tabelę telewizorów (strony Samsung i LG z §1.3) i dopisać nowy rok modelowy.
5. Uruchomić serię z prawdziwymi urządzeniami (3.4) i test na iPhonie 7.
6. Zasady przesuwania podłogi: Poziom 2 podnosimy tylko gdy (a) udział klas poniżej podłogi < 0,5 % globalnie **i** w Polsce przez dwa kwartały, (b) nowa zależność tego wymaga albo koszt utrzymania jest wyraźny, **i** (c) właściciel zgadza się wycofać iPhone 7 jako urządzenie
   testowe (inaczej iOS 15.4 zostaje). Poziom 1 podnosimy razem z minimum Next.js/Tailwinda. Zmiana = nowy PR z `package.json`, tabelą w tym pliku i wpisem w `DECYZJE-PRODUKTOWE.md`.
7. Zaktualizować datę „Stan” na górze i listę rzeczy niesprawdzonych (§7).

### 3.6 Definicja ukończenia dla każdej zmiany UI

Przed wydaniem (lista dla agenta; pełna ścieżka wydań bez zmian: [RELEASE-PROCESS.md](RELEASE-PROCESS.md)):

- [ ] `npm run typecheck`, `npm run lint`, `npm run quality:docs`, testy dotykanego obszaru; zmiana odtwarzacza: testy `tests/unit/` dla odtwarzacza.
- [ ] Zrzuty w czterech szerokościach (320, 390, 768, 1280) i w trzech silnikach (Chromium, WebKit, Firefox); brak poziomego przewijania.
- [ ] Wszystko, co robi zmiana, działa **bez** `:has()`, `color-mix()`, `oklch()`, kontenerowych jednostek i `dvh` albo ma wartość zapasową (Poziom 2 = Safari 15.4/Chrome 100); każda nowa funkcja CSS/API sprawdzona w `@mdn/browser-compat-data` lub caniuse z celem z §1.4.
- [ ] Tekst powiększony do 200 % i `prefers-reduced-motion` nie psują układu; fokus klawiatury widoczny; kontrast AA; cel dotyku ≥ 24 px (44 px na telefonie).
- [ ] Nowe teksty we wszystkich 8 językach (parytet katalogów pilnuje CI); długie niemieckie/portugalskie etykiety się mieszczą.
- [ ] Zmiana dotyka odtwarzacza, ładowania skryptów lub globalnego CSS: ręczny test na iPhonie 7 (5 min) i przebieg bez MSE.
- [ ] Wygląd: podgląd zatwierdzony przez właściciela (szybka ścieżka: [RELEASE-PROCESS.md](RELEASE-PROCESS.md)); płatności/dostęp/baza: pełna ścieżka.
- [ ] Gdy zmieniono `browserslist`, wersję Next/Tailwind/hls.js lub tabelę w tym dokumencie: wpis w §3.5 pkt 6 i test spójności.

## 4. Postępowanie progresywne (zasady kodowania)

- Najpierw treść w HTML (renderowanie serwerowe, które już mamy), potem ulepszenia. Strony treści (regulamin, polityki, o nas) mają działać **bez JS** i mieć `<noscript>`.
- Funkcje CSS nowsze niż Poziom 2 tylko z `@supports` i wartością zapasową obok; nie opieramy układu na `:has()`, `dvh`, `color-mix()`, `@container` bez drugiej drogi.
- Wykrywanie możliwości, nie wersji (`CSS.supports`, `'ManagedMediaSource' in window`, `canPlayType`); sprawdzanie User-Agenta tylko do telemetrii i komunikatu.
- `viewport`: dziś `maximumScale: 1` i `userScalable: false` w `app/layout.tsx` blokują powiększanie szczypnięciem; to narusza WCAG 1.4.4 i **zapali axe** (reguła `meta-viewport`, poziom `serious`). Do usunięcia przed włączeniem bramki axe (R2).
- Szacunek rozmiaru tekstu w `rem`, układ nie zakłada stałej wysokości dla tekstu; tryb wysokiego kontrastu (`forced-colors`) wymaga jawnych obramowań przycisków (dziś zero reguł `forced-colors`).
- Własne polyfille tylko warunkowo i leniwie, przez `instrumentation-client` ([Next.js](https://nextjs.org/docs/architecture/supported-browsers)); nic dla Poziomu 3 poza komunikatem.

## 5. Plan wdrożenia: PR-y po kolei

Kolejność = priorytet. Szacunki w dniach pracy agenta (z przeglądem i czekaniem na CI). Pliki oznaczone „nowy” jeszcze nie istnieją.

| # | PR (tytuł) | Wysiłek | Pliki | Zależności / uwagi |
|---|---|---|---|---|
| R1 | `chore(browserslist): align targets with support tiers` | 0,5 d | `package.json`, `tests/unit/docs/` | zmierzyć rozmiar bundla przed/po; decyzja 1 podjęta (TAK); patrz §1.4 |
| R2 | `fix(a11y): allow pinch zoom` | 0,5 d | `app/layout.tsx` | wygląd: szybka ścieżka; usuwa blokadę dla axe i WCAG 1.4.4 |
| R3 | `test(compat): browserslist and tier table stay in sync, eslint-plugin-compat` | 1 d | `eslint.config.mjs`, `package.json`, test nowy `tests/unit/docs/device-tiers.test.ts` <!-- docs-check:ignore --> | +10–40 s na PR; ewentualnie podpiąć kontrolę iOS 15 jako bramkę `compat` w `local-ci.mjs` i `ci.yml` (pilnuje `ci-parity`) |
| R4 | `fix(css): iOS 15 findings` (jeśli kontrola iOS 15 pokaże błędy) | 1–2 d | CSS komponentów, ew. dodatkowy przebieg Lightning CSS po Tailwindzie z celem iOS 15 | zależy od wyników `npm run ops:ios15-check` ([IOS15-COMPAT-CHECK.md](IOS15-COMPAT-CHECK.md)); wymaga zbudowanej strony |
| R5 | `test(e2e): device matrix smoke` | 1,5 d | `playwright.config.ts`, `tests/e2e/device/*.spec.ts` <!-- docs-check:ignore -->, `package.json` | projekty: Chromium desktop, WebKit „iPhone 13”, Chromium „Pixel 7”, Firefox desktop; **wykorzystać i nie dublować** macierzy z `scripts/ops/device-shots.mjs` ([DEVICE-TESTING.md](DEVICE-TESTING.md)) |
| R6 | `ci: ui-smoke job and axe-core` | 1,5 d | `.github/workflows/ci.yml`, `scripts/ops/local-ci.mjs`, `package.json` (`@axe-core/playwright`) | po R2 i R5; zielony axe może wymagać poprawek treści (osobne PR-y); filtr ścieżek; parytet lokalny |
| R7 | `feat(player): capability message and legacy shield` | 2 d | `app/components/PlayerErrorOverlay.tsx`, `app/components/VideoPlayer.tsx`, `app/layout.tsx`, `lib/i18n/catalog/*.json` | wykrycie `CSSLayerBlockRule`/`Promise`/`fetch`, baner „za stara przeglądarka”, `<noscript>`, komunikat „ta przeglądarka nie odtwarza” zamiast ogólnego błędu |
| R8 | `ci: nightly device workflow (matrix, throttling, Lighthouse CI, visual regression)` | 2–3 d | `.github/workflows/device-nightly.yml` <!-- docs-check:ignore -->, `lighthouserc.json` <!-- docs-check:ignore -->, `tests/e2e/__screenshots__/` <!-- docs-check:ignore --> | po R5/R6; progi z §3.2; zgłoszenie GitHub przy porażce; pomijanie, gdy `main` bez zmian |
| R9 | `feat(telemetry): coarse engine bucket` | 1 d | `lib/telemetry/beacon-contract.ts`, `services/pp-collector/`, `docs/architecture/admin-telemetry.md` | decyzja 5 (TAK, z warunkami): tylko rodzina silnika + przedział wersji, bez User-Agenta i bez identyfikatorów; **najpierw wpis w Polityce prywatności** (`app/components/legal/PrivacyPl.tsx`, `app/components/legal/PrivacyEn.tsx`, szkic `docs/legal/DRAFT-polityka-prywatnosci-uzupelnienia.md`) i zgodność z `docs/legal/STORAGE-INVENTORY.md`; projekt: wartość z małego zamkniętego zbioru (np. `blink-111+`, `webkit-15`, `gecko-128+`, `other`) wyliczana w przeglądarce, kolektor odrzuca inne wartości |
| R10 | `ops(briefing): device status line` | 0,5 d | `scripts/ops/briefing.mjs`, `docs/operations/DAILY-BRIEFING.md` | po R8 |
| R11 | `ci: real-device cloud workflow` | 1,5 d | `.github/workflows/device-cloud.yml` <!-- docs-check:ignore -->, `scripts/ops/device-cloud.mjs` <!-- docs-check:ignore -->, `browserstack.yml` <!-- docs-check:ignore --> | **właściciel zakłada konto i sekret** (3.4); najpierw darmowy plan LambdaTest |
| R12 | `ops(device): quarterly review script` | 0,5 d | `scripts/ops/device-review.mjs` <!-- docs-check:ignore -->, ten dokument | drukuje tabelę zasięgu i listę kontrolną z §3.5 |
| R13 | `feat(video): progressive MP4 rendition` (**odłożone, warunkowe, poza kolejką**) | 3–5 d | `scripts/hls/encode-hls.mjs`, `lib/modules/video-pipeline/`, `lib/modules/playback/`, `CLAUDE.md` §4.17 | decyzja 4: NIE TERAZ. Wraca tylko, gdy telemetria (R9) pokaże ≥ 0,5 % nieudanych startów z powodu braku MSE; wtedy zmiana §4.17 wymaga najpierw pokazania właścicielowi dokładnego nowego brzmienia. Dodatkowy plik na film (jedna rendycja 540p ok. 11 MB/min, szacunek) |
| R14 | (opcjonalnie, warunkowe) `feat(css): flatten cascade layers for Chromium < 99` | 3–5 d | `postcss.config.mjs` | tylko jeśli telemetria (R9) pokaże sensowny udział telewizorów 2021–2023; ryzyko regresji kolejności CSS |

Łączny koszt R1–R12: ok. **13–18 dni agenta** (R13–R14 warunkowe, poza kolejką i sumą: 6–10 dni), w tym ok. 8–9 dni do pełnego automatu PR + nocnego (R1–R8).

## 6. Decyzje właściciela

Decyzje zapadły 2026-12-23 (1, 2, 3, 5: TAK; 4: NIE TERAZ), treść na górze dokumentu. Co z nich wynika dla kolejności prac:
R1 (podłoga) i R11 (konto w chmurze: czeka na właściciela) są odblokowane; R6/R8 pilnują limitu 10 USD; R9 (telemetria) wymaga najpierw wpisu w Polityce prywatności;
R13 (MP4) jest odłożone do czasu, aż telemetria pokaże ≥ 0,5 % nieudanych startów.

## 7. Uczciwe granice: czego nie da się zagwarantować

- **Playwright WebKit to nie iPhone.** Na Linuksie/Windowsie to własna kompilacja WebKit; nie odtworzy pamięci iOS, ograniczeń MSE sprzed 17.1, ITP ani zachowania wbudowanych przeglądarek. Pewność daje tylko prawdziwe urządzenie.
- **Nie przetestujemy dokładnych starych wersji** (Chrome 100, Firefox 115, Safari 15.4) w CI: Playwright uruchamia wyłącznie dołączoną, aktualną kompilację. Starsze silniki: statyczna kontrola zgodności, chmura, iPhone 7.
- **Lodówka, Vidaa, Fire TV, PS5, Switch:** nie znalazłem publicznej dokumentacji wersji silnika i obsługiwanych API (MSE, HLS). Wersje dla Samsung i LG są z oficjalnych tabel, ale Samsung nie podaje, który model ma MSE, w wyciągniętym tekście. Dopóki nie mamy User-Agenta z prawdziwego urządzenia, to **Poziom 3 z założenia**.
- **Interfejs 10-stopowy** (pilot, fokus, odległość) nie jest testowany automatem; na telewizorach sprawdzamy tylko, czy strona się wyświetla i wideo startuje.
- **Udziały z caniuse-lite i StatCounter to nie nasza publiczność.** StatCounter nie rozróżnia wiarygodnie wersji iOS (anty-fingerprinting), a liczby z tych źródeł rozjeżdżają się między miesiącami; do czasu R9 nie znamy realnego rozkładu naszych widzów. Cloudflare Radar nie był użyty.
- **Zewnętrzne skrypty** (Stripe, Turnstile, Google) mają własne progi i mogą zablokować logowanie lub płatność na starych przeglądarkach niezależnie od naszego kodu (§1.5).
- **Automatyczna dostępność** wykrywa tylko część problemów WCAG ([Playwright](https://playwright.dev/docs/accessibility-testing)); ludzki przegląd (czytnik ekranu, klawiatura) zostaje w przeglądzie kwartalnym.
- **Wydajność na słabym sprzęcie** to symulacja (CPU 4x/6x, łącze), nie pomiar na prawdziwym telefonie za 300 zł.
- **Ceny** pochodzą ze stron producentów i agregatorów z 2026-12-22 (BrowserStack: oficjalna strona; Sauce Labs: agregator; cena miesięczna BrowserStack bez rabatu rocznego nieopublikowana); przed zakupem potwierdzić na stronie.
- **Stawka GitHub Actions** za minuty ponad limit (ok. 0,008 USD/min dla Linuksa) jest z pamięci i nie została sprawdzona.
- **Nic z tego nie obiecuje „działa na każdym urządzeniu”.** Obiecuje: znane progi, automat, który zauważa regresję w ciągu doby, i komunikat zamiast pustego ekranu poniżej progu.
