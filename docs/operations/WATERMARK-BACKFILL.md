# Znak wodny w istniejących filmach: plan przekodowania (do akceptacji właściciela)

Stan: **plan, nic nie wykonano.** Pomiar 2026-12-03 (same odczyty: baza produkcyjna, R2 przez `rclone size`). Nowe filmy po
wydaniu gałęzi `feat/video-watermark` dostają znak same ([`VIDEO-PIPELINE.md`](VIDEO-PIPELINE.md) §9 „Znak wodny”); ten
dokument dotyczy filmów zakodowanych wcześniej, które znaku nie mają.

## 0. Podgląd na żywo (przed decyzją)

Na prośbę właściciela trzy istniejące filmy zakodowano ze znakiem **obok** wersji, które grają (bez zmian w bazie i w
istniejących plikach): `dla-patronow` (1080p, 23 s), `test-transkodowania` (720p, 60 s), szkic `czesc` (720p 60 kl./s, 36 s).
Pionowego filmu w bibliotece nie ma (pion sprawdzono na klipie syntetycznym, `VIDEO-PIPELINE.md` §9).

- **Pliki:** `polutek-hls/videos/<id>/v/wmprev/` (ok. 0,12 GB razem). Prefiks leży w katalogu filmu, bo Worker `hls-edge`
  czyta tylko `videos/<id>/v/<wersja>/`; nazwa `wmprev` nie zderza się z wersjami kolejki (`v<N>`), nic w bazie na nią
  nie wskazuje, więc żaden widz jej nie dostanie, a crony jej nie ruszą (usunięcie całego filmu skasowałoby ją razem z nim).
- **Strona:** `https://www.pawelperfect.com/podglad-znaku?k=<klucz>` (`app/podglad-znaku/`, wymaga wydania aplikacji).
  Dostęp: zalogowana sesja (middleware) **i** klucz `k` = HMAC z `HLS_TOKEN_SECRET`
  (`watermarkPreviewKey()` w `lib/modules/playback/application/watermark-preview.ts`; nowego sekretu nie ma, klucz
  podaje agent właścicielowi, nie trafia do repo). Bez klucza 404. `noindex`: nagłówek `X-Robots-Tag`, meta robots,
  `Disallow` w `robots.txt`. Odtwarzanie zwykłą drogą: tokeny HLS (6 h, chronione) i Worker `video.pawelperfect.com`;
  przełącznik „bez znaku (dzisiaj) / ze znakiem” w tym samym miejscu filmu, wybór jakości 234p–1080p, natywny pełny ekran.
- **Klucz na serwerze** (wypisuje tylko klucz, nie sekret):
  `ssh serwerek 'cd /opt/serwerek/apps/polutek && S=$(grep ^HLS_TOKEN_SECRET= app.env | cut -d= -f2-); printf "watermark-preview:v1" | openssl dgst -sha256 -hmac "$S" -binary | basenc --base64url | cut -c1-32'`
  (jeśli wartość w `app.env` jest w cudzysłowie, usuń cudzysłowy).
- **Sprzątanie podglądu** (po decyzji; kasuje tylko próbne kopie):
  `for id in aa229b35-e37d-46a2-959b-d016ad7b6a68 6f12ebad-5a0e-4eb4-99a1-b62b0a249bdd c52f0407-b0e8-4b5c-b6d3-a9f152653002; do rclone purge R2:polutek-hls/videos/$id/v/wmprev; done`
  (rclone z kluczami R2 aplikacji jak w `backup.sh`), potem PR usuwający `app/podglad-znaku/`, `watermark-preview.ts`,
  jego test i wpisy w `middleware.ts`/`app/robots.ts`.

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

- **Czas kodowania (zmierzone):** podgląd (rozdz. 0) kodował prawdziwe oryginały w tymczasowym kontenerze ograniczonym do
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
2. **Akceptacja właściciela** wyglądu na teście (rozmiar, przezroczystość 0,5; ewentualna zmiana: `HLS_WATERMARK_OPACITY`
   albo stałe w `WATERMARK_DEFAULTS` i ponowny test).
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
3. Czy szkic `czesc` też ma zostać ze znakiem (proponuję tak, dla spójności).
4. Zgoda na usunięcie starych wersji HLS po 24-48 h (trwałe).
5. Osobno, poza znakiem: co z ok. 381 MiB osieroconych oryginałów w `polutek` i z retencją kopii zapasowych w R2
   (to one trzymają R2 przy 10 GB).
6. ~~Czy plakat i miniatury mają mieć znak~~ **Rozstrzygnięte 2026-12-03: nie.** Plakat to klatka z czystego oryginału.
