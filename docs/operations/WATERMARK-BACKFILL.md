# Znak wodny w istniejących filmach: przekodowanie wykonane 2026-12-03/04, wycofane 2026-12-06

> **Stan od 2026-12-06 (decyzja właściciela): znak NIE jest już wypalany w plikach HLS.** Adres WWW.PAWELPERFECT.COM
> jest nakładką w odtwarzaczu nad paskiem kontrolek ([`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9.1); nowe kodowania
> powstają bez znaku (`HLS_WATERMARK_ENABLED` domyślnie wyłączony). **Do zrobienia po wydaniu:** aktywne wersje 5 filmów
> (tabela i wpisy niżej) mają jeszcze wypalony znak, więc trzeba je przekodować tą samą procedurą (§4, „Zakoduj ponownie”,
> nowa wersja `v<N+1>` obok, poprzednia zostaje jako okno cofnięcia), worker bez `HLS_WATERMARK_ENABLED`. Do tego czasu
> widz widzi dwa napisy (wypalony w prawym górnym rogu i nakładkę w prawym dolnym). Konsekwencja decyzji: kto pobierze
> segmenty HLS albo nagra obraz poza odtwarzaczem, nie ma znaku; nakładkę da się ukryć narzędziami deweloperskimi.
> Reszta dokumentu to historia wypalania (zapis decyzji i kosztów).


Stan: **wykonane.** Wszystkie 5 filmów przekodowano ze znakiem wodnym (2026-12-03/04), każdy nową wersją HLS obok starej:

| Film | Wersja bez znaku | Wersja ze znakiem (aktywna) |
|---|---|---|
| `czesc` (szkic) | v2 | v3 |
| `dla-patronow` | v2 | v3 |
| `czesc-all-star` | v1 | v2 |
| `jj` | v2 | v3 |
| `test-transkodowania` | v2 | v3 |

- **Plakaty i miniatury nie mają znaku** (decyzja właściciela 2026-12-03, §3): plakat to klatka z czystego oryginału.
- **Ścieżka wycofania:** `scripts/ops/restore-video-version.ts` (§4 pkt 4) przywraca poprzednią wersję filmu jednym
  poleceniem, bez kasowania czegokolwiek.
- **Stare wersje HLS (bez znaku) zostają** jako okno cofnięcia. Skasować je wolno dopiero po zgodzie właściciela
  (trwałe usunięcie, 24-48 h po przełączeniu; §4 pkt 5).
- **Znak powiększony (2026-12-04):** właściciel uznał znak za za mały. Nowy rozmiar: ok. 16% szerokości kadru 16:9
  (było 10,5%; `HLS_WATERMARK_SCALE`, [`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9). Wersje z tabeli wyżej mają jeszcze
  **mały** znak; po wydaniu tej zmiany wszystkie 5 filmów trzeba przekodować jeszcze raz (kolejna wersja `v<N+1>` obok,
  ta sama procedura i okno cofnięcia co w §4). Do tego czasu tabela opisuje stan z małym znakiem.
- **Drugie przekodowanie wykonane 2026-12-04** (duży znak, v4/v3 aktywne; wersje z małym znakiem zostają jako okno
  cofnięcia). Po obejrzeniu właściciel uznał, że znak stoi za daleko od rogu: litery mają teraz stać 1,6% krótszego boku
  od góry i prawej (17 px w 1080p zamiast 55 px; [`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9). Filmy przekodowano
  2026-12-04 (v5/v4), a stare wersje skasowano za zgodą właściciela.
- **Odstęp 3% (2026-12-04):** w odtwarzaczu (ok. 708×397 px, zaokrąglone rogi) litery przy 1,6% stały ok. 7 px od prawej
  krawędzi i wyglądały na przyklejone. Nowy odstęp liter: 3% krótszego boku od góry i prawej (32 px w 1080p, 22 px w 720p,
  min. 8 px; w odtwarzaczu ok. 12-13 px). **Przekodowane 2026-12-04/05** (wydanie `c958c30e`): `czesc` v6, `dla-patronow` v6,
  `czesc-all-star` v5, `jj` v6, `test-transkodowania` v6; zmierzone litery 33/33 px w 1080p, 22-23 px w 720p, 8-9 px w 234p.
  Poprzednie wersje (v5/v4) zostają jako okno cofnięcia.
- **Nowy napis WWW.PAWELPERFECT.COM (2026-12-05):** właściciel zmienił tekst znaku z POLUTEK.COM na WWW.PAWELPERFECT.COM.
  Ten sam krój, otoczka i nieprzezroczystość 0,5, **ta sama wysokość liter** (46 px ramki / ok. 32 px liter w 1080p) i ten sam
  odstęp 3% od rogu; napis jest dłuższy, więc znak ma ok. 30% szerokości kadru 16:9 (było ok. 16%), a w pionie 9:16 jest
  ograniczony do 45% szerokości (tam litery ok. 83% wielkości z poziomu). Pokrętło `HLS_WATERMARK_SCALE` oznacza teraz
  wysokość znaku (domyślnie 0,0423), nie szerokość ([`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9). Po wydaniu wszystkie
  5 filmów trzeba przekodować jeszcze raz tą samą procedurą (§4), poprzednie wersje zostają jako okno cofnięcia.
- Tymczasowy podgląd (strona `/podglad-znaku`, kopie `v/wmprev/`) został usunięty po decyzji właściciela; opis niżej
  (§1-§6) to plan sprzed wykonania, zachowany jako zapis decyzji i kosztów.

Pomiar 2026-12-03 (same odczyty: baza produkcyjna, R2 przez `rclone size`). Nowe filmy dostają znak same
([`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9 „Znak wodny”); ten dokument dotyczył filmów zakodowanych wcześniej.

## 1. Co mamy (pomiar)

| | Wartość |
|---|---|
| Filmy | **5** (4 opublikowane: `jj`, `dla-patronow`, `test-transkodowania`, `czesc-all-star`; 1 szkic: `czesc`) |
| Łączny czas | **200 s = 3 min 20 s** (23-60 s na film) |
| Oryginały (master) | **wszystkie 5 są w R2** (`polutek`, `VideoOriginal` = READY): 12-71 MiB, razem ok. 176 MiB. Przekodowanie nie wymaga ponownego wgrywania |
| Aktywne wersje HLS | 5 wersji, razem ok. **215 MB** (32-55 MB na film; rendycje 234p-720p, jeden film 1080p) |
| Nieaktywne stare wersje HLS | 4 wersje `v1`, razem ok. 22 MB (grają tylko odtwarzacze z jeszcze ważnym tokenem, czyli w praktyce nic) |
| Bucket `polutek-hls` | 237 MB (266 obiektów) |
| Bucket `polutek` (oryginały) | 587 MB (19 obiektów), w tym **ok. 381 MiB plików bez wiersza w bazie** (12 obiektów po usuniętych filmach, największy 251 MiB) i 3,7 MiB oryginału `SUPERSEDED` |
| Miniatury (`polutek-thumbnails`, `-private`) | 2,5 MB |
| Kopie zapasowe (`serwerek-backups`) | **9,32 GB (8,68 GiB)**, 647 obiektów |
| Razem (buckety widoczne dla tokenów aplikacji i kopii) | ok. **10,15 GB (9,45 GiB)** |

Wniosek: limit darmowego R2 (10 GB-miesiąc) przekraczają **kopie zapasowe** (ok. 92% zajętości), nie wideo. Całe wideo to ok. 0,83 GB.

## 2. Ile to kosztuje

- **Czas kodowania (zmierzone):** podgląd (usunięty) kodował prawdziwe oryginały w tymczasowym kontenerze ograniczonym do
  2 CPU, preset `slow`: `dla-patronow` 23 s 1080p w 441 s (19× czasu filmu), `test-transkodowania` 60 s 720p w 328 s (5,5×),
  `czesc` 36 s 720p 60 kl./s w 341 s (9,5×); razem 119 s materiału w 18,5 min. Kontener `encoder` nie ma limitu CPU
  (tylko `cpu_shares`), więc na 4 vCPU będzie szybciej. Dla całej biblioteki (200 s): **ok. 20-35 minut pracy `encoder`
  łącznie**, po jednym filmie (kolejka koduje jeden naraz). Sam znak dokłada ok. 3,5% czasu.
- **Gdzie kodować:** na obecnym serwerze (kontener `encoder`, CPU, bez GPU). Tymczasowa maszyna Hetzner (jak przy
  `release-build`) się nie opłaca: przygotowanie maszyny, kopiowanie oryginałów i sekretów R2 trwa dłużej niż samo kodowanie,
  a sekretów nie wolno kopiować na maszyny tymczasowe (CLAUDE.md §8.1). Wróćmy do tego dopiero przy bibliotece rzędu godzin.
- **Pieniądze:** 0 EUR za serwer. R2: nowe wersje dokładają tymczasowo ok. **0,22 GB** (rozmiar jak obecne wersje, +1-2% za
  znak); nawet gdyby leżały cały miesiąc ponad limitem, to ok. 0,22 × 0,015 USD = **ok. 0,003 USD**. Operacje: ok. 200 zapisów
  (klasa A) i kilkaset odczytów, przy limicie 1 mln / 10 mln miesięcznie bez znaczenia.
- **„Podwojenie zajętości”** dotyczy tylko HLS (0,22 GB → 0,44 GB na czas przejścia), nie całych 10 GB. Po akceptacji i
  usunięciu starych wersji wideo wraca do dzisiejszego rozmiaru (stare 237 MB zastąpione nowymi ok. 220 MB).
- **Strona w trakcie:** kodowanie spowalnia stronę o ok. 25% ([`SERWEREK.md`](SERWEREK.md) §14); dla 2-3 minut na film to
  akceptowalne, najlepiej wieczorem albo w nocy. Wydanie (deploy) przerywa trwające kodowanie: nie przekodowywać w trakcie wydania.

## 3. Co się dzieje z linkami, tokenami i cache

- **Linki do filmów** (`/<slug>`, osadzenia `/embed/<slug>`, RSS, oEmbed) się nie zmieniają: strona zawsze pyta
  `/api/media-source`, a plan wskazuje aktywną wersję.
- **Nowa wersja = nowy prefiks** `videos/<id>/v/v<N+1>/` (nigdy nie nadpisujemy wersji). Worker `hls-edge` buduje adres z
  wersji, więc **nie trzeba czyścić cache Cloudflare**: stare segmenty (`immutable`) po prostu przestają być pobierane,
  nowe trafiają do cache przy pierwszym obejrzeniu.
- **Tokeny HLS** są podpisane na `<videoId>/<wersja>`. Po przełączeniu nowe plany dostają token nowej wersji; odtwarzacz,
  który już gra, gra starą wersję do końca swojego tokenu (5 min dla chronionych, do 6 h dla publicznych), potem odnawia
  plan i przechodzi na nową. Dlatego **starej wersji nie kasujemy wcześniej niż 6 h po przełączeniu** (proponuję 24-48 h,
  jako okno na cofnięcie).
- **Plakaty i miniatury nie mają znaku** (decyzja właściciela 2026-12-03): `poster.jpg` nowej wersji to klatka z czystego
  oryginału, nie z rendycji ze znakiem (`VIDEO-PIPELINE.md` §9). Istniejące miniatury się nie zmieniają: worker
  tworzy miniaturę z plakatu tylko filmom bez własnej miniatury, a gdyby taką tworzył, też byłaby bez znaku.
  **Warunek przekodowania:** wydanie z tą zmianą na produkcji (wcześniejszy enkoder brał plakat z górnej rendycji, ze znakiem).
- Przełączenie robi sam worker (asset `READY` + aktywna trasa po weryfikacji wyniku); niepełny wynik nigdy nie jest widoczny.

## 4. Strategia bezpiecznej podmiany

Mechanizm już istnieje: panel `admin.pawelperfect.com` → Treści → film → kodowanie → **„Zakoduj ponownie”** (nowe zadanie,
nowa wersja `v<N+1>` z aktywnego oryginału, stara gra do chwili przełączenia, audyt `VIDEO_REENCODE_REQUESTED`).

Kolejność:

0. **Warunek:** PR `feat/video-watermark` scalony i wydany zwykłym procesem; w logu `encoder` linia `started` z
   `"watermark":{"opacity":0.5}`.
1. **Film testowy: szkic `czesc`** (36 s, niepubliczny, więc widzowie nic nie widzą). „Zakoduj ponownie”, potem sprawdzić:
   zadanie `SUCCEEDED`, `meta.json`/log z pozycjami znaku, podgląd w panelu: znak w prawym górnym rogu w każdej jakości
   (ręczny wybór 1080p…234p w menu jakości), telefon i pełny ekran, dźwięk, przewijanie.
2. **Akceptacja właściciela** wyglądu na teście (rozmiar, przezroczystość 0,5; ewentualna zmiana: `HLS_WATERMARK_OPACITY`,
   `HLS_WATERMARK_SCALE` albo stałe w `WATERMARK_DEFAULTS` i ponowny test).
3. **Opublikowane filmy po jednym**, od najmniej oglądanego: `dla-patronow`, `czesc-all-star`, `jj`, `test-transkodowania`
   (kolejność do zmiany). Po każdym: odtworzenie na stronie (zalogowany i niezalogowany), sprawdzenie znaku w 2 jakościach.
4. **Okno cofnięcia 24-48 h:** stare wersje zostają. Cofnięcie filmu jednym poleceniem (ponowna aktywacja assetu
   poprzedniej trasy przez `VideoPlaybackRouteService.activateRoute`, `activatedBy: ADMIN`, audyt
   `VIDEO_PLAYBACK_ROUTE_ACTIVATED`; nic nie kasuje, wersja ze znakiem zostaje i da się ją przywrócić tak samo):
   `ssh serwerek 'cd /opt/serwerek/apps/polutek && docker compose exec -T encoder npx tsx scripts/ops/restore-video-version.ts <videoId> --apply'`
   (bez `--apply` tylko wypisuje trasy i co by przywrócił; `<videoId> <assetId> --apply` aktywuje wskazany asset).
5. **Sprzątanie** (trwałe usunięcie, więc tylko za zgodą właściciela): w panelu „Usuń” przy starych wersjach HLS
   (`v1`, `v2`; aktywnej nie da się usunąć). Zwalnia ok. 237 MB.

## 5. Ryzyka

| Ryzyko | Ocena | Co robimy |
|---|---|---|
| Przekroczenie darmowego R2 przez nowe wersje | pomijalne (+0,22 GB na kilka dni, ok. 0,003 USD) | sprzątanie starych wersji po oknie cofnięcia |
| R2 już ponad 10 GB przez kopie zapasowe | istniejące, niezależne od znaku | osobna decyzja: retencja kopii godzinowych (30 dni w R2) i/lub usunięcie ok. 381 MiB osieroconych oryginałów |
| Znak nieczytelny w 234p na białym tle | znane: rozpoznawalny, ale miękki (rendycja awaryjna dla słabych łączy) | od 360p czytelny wszędzie; większy minimalny rozmiar = skok wielkości przy zmianie jakości |
| Kodowanie przerwane przez wydanie | niskie | nie wydawać w trakcie; zadanie wraca do kolejki samo |
| Widz w trakcie oglądania | brak przerwy | gra starą wersję do końca tokenu, potem nową |

## 6. Decyzje dla właściciela

1. Zgoda na przekodowanie 5 filmów w kolejności z pkt 4 (najpierw szkic `czesc`).
2. Wygląd znaku po teście: przezroczystość 0,5 i rozmiar ok. 10,5% szerokości kadru (zmiana to jedna wartość).
   **Rozstrzygnięte 2026-12-04: za mały, powiększony do ok. 16%** (`HLS_WATERMARK_SCALE`, domyślnie 0,285).
3. Czy szkic `czesc` też ma zostać ze znakiem (proponuję tak, dla spójności).
4. Zgoda na usunięcie starych wersji HLS po 24-48 h (trwałe).
5. Osobno, poza znakiem: co z ok. 381 MiB osieroconych oryginałów w `polutek` i z retencją kopii zapasowych w R2
   (to one trzymają R2 przy 10 GB).
6. ~~Czy plakat i miniatury mają mieć znak~~ **Rozstrzygnięte 2026-12-03: nie.** Plakat to klatka z czystego oryginału.
