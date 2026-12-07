# Własny pipeline wideo: upload, kolejka kodowania, worker, HLS (2026-10-03)

Decyzja właściciela 2026-10-02: **żadnych zewnętrznych dostawców wideo** (Mux, Cloudflare Stream, Vimeo, YouTube). Wideo wgrywamy, kodujemy i serwujemy sami. Dostarczanie (Worker `video.pawelperfect.com`, token HMAC) opisuje `docs/operations/HLS-SELF-HOSTED.md` i `docs/architecture/self-hosted-hls.md`; ten dokument opisuje to, co dzieje się **przed** dostarczaniem.

```
przeglądarka (admin)                      serwerek                                   Cloudflare R2
  |  presigned multipart PUT  ------------------------------------------------>  polutek (oryginały, prywatny)
  |  POST complete -> aplikacja sprawdza rozmiar + magic bytes, tworzy zadanie
  v
Postgres: VideoEncodeJob (QUEUED) <---- worker (kontener "encoder") SELECT ... FOR UPDATE SKIP LOCKED
                                         1. pobiera oryginał z R2 do /work
                                         2. ffprobe: limity, brak obrazu
                                         3. encode-hls.mjs (nice 10): jeden proces ffmpeg, cała drabinka
                                         4. wgrywa HLS do polutek-hls (master.m3u8 na końcu)
                                         5. weryfikuje obiekty -> VideoAsset(SELF_HLS, READY) + aktywna trasa
                                         6. (opcjonalnie) publikuje film
```

## 0. Upload oryginału (przeglądarka -> R2, wznawialny)

Admin wgrywa **oryginał** bezpośrednio do prywatnego bucketa `polutek` przez presigned **multipart** (nic nie idzie przez serwer aplikacji):

1. `POST /api/admin/videos/<id>/original-upload/multipart` (`fileName`, `fileSize`, `contentType`): walidacja (rozszerzenie z listy: mp4, m4v, mov, webm, mkv, avi, ts, mts, m2ts; typ `video/*` lub pusty; rozmiar 64 KiB .. **10 GiB**, zmienna `VIDEO_UPLOAD_MAX_BYTES`, twardy sufit 50 GiB), `CreateMultipartUpload`, wiersz `VideoOriginal` (UPLOADING, `uploadId`, układ części: 16 MiB, więcej tylko gdy trzeba zmieścić się w 10 000 części). Odmawia, gdy film ma aktywne kodowanie; poprzedni niedokończony upload tego filmu jest porzucany (i abortowany w R2).
2. Przeglądarka prosi o presigned PUT-y partiami po 50 (`.../multipart/parts`, ważne 2 h), wysyła 4 części równolegle (XHR, postęp/prędkość/ETA), każdą część ponawia 4 razy (odnawia URL). Po przeładowaniu strony `GET .../multipart?originalId=` mówi, które części R2 już ma, i wysyłane są tylko brakujące (klucz wznowienia w `localStorage`: film + nazwa + rozmiar + mtime).
3. `POST .../multipart/complete` (lista części z ETagami): `CompleteMultipartUpload`, potem **weryfikacja tego, co naprawdę leży w R2**: rozmiar = zadeklarowany i <= limit, **magic bytes** (MP4/MOV, Matroska/WebM, AVI, MPEG-TS/M2TS; nazwa i typ z przeglądarki nie wystarczają). Plik, który nie przejdzie, jest **kasowany z R2**, oryginał dostaje `FAILED` z powodem, audit `VIDEO_ORIGINAL_UPLOAD_REJECTED`. Poprawny: oryginał `READY`, poprzednie `SUPERSEDED`, `Video.activeOriginalId`, zadanie kodowania w kolejce. Ponowne `complete` jest idempotentne.
4. `DELETE .../multipart?originalId=` = Anuluj (abort w R2).

Bucket `polutek` zostaje **prywatny** (bez `r2.dev`, bez domeny publicznej). Jednorazowo trzeba ustawić **CORS** (przeglądarka PUT-uje na adres S3 i musi odczytać `ETag`): `npx wrangler r2 bucket cors set polutek --file scripts/hls/originals-cors.json` (plik: dozwolone originy `https://www.pawelperfect.com`/`https://pawelperfect.com`, metody PUT/GET/HEAD, `ExposeHeaders: ETag`). Niedokończone uploady: R2 kasuje części po 7 dniach, a cron `abandon-stale-originals` (timer `polutek-cron-abandon-stale-originals`, 04:30 UTC) w tym samym wieku abortuje multipart i ustawia wiersz `VideoOriginal` na `ABANDONED` (`?dryRun=1` tylko liczy).

Audit (`lib/modules/audit`): `VIDEO_ORIGINAL_UPLOAD_PROVISIONED`, `_COMPLETED`, `_REJECTED`, `_ABORTED`, `VIDEO_ORIGINAL_UPLOADS_ABANDONED` (cron), `VIDEO_ENCODE_ENQUEUED`, `_STARTED`, `_SUCCEEDED`, `_FAILED`, `_CANCEL_REQUESTED`, `_CANCELLED`. Trasy są za `requireAdminForApi`, CSRF i limitem żądań z middleware (start/complete/abort: 20/min).

## 1. Kolejka (Postgres, bez Redisa)

Tabela `VideoEncodeJob` (migracja `20261003100000_add_video_encode_job`). Wybór: **zwykła tabela + `SELECT … FOR UPDATE SKIP LOCKED`**, nie pg-boss. Powód: potrzebujemy jednego typu zadania, jednego workera i widoku w adminie; pg-boss dokłada własny schemat i migracje, własne stany i zależność, a i tak musielibyśmy dopisać postęp, ETA, anulowanie i heartbeat. Tabela to ~200 linii kodu, w pełni pod kontrolą, w tej samej bazie i w tych samych kopiach zapasowych.

- **Stany:** `QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED` (`QUEUED` po błędzie przejściowym). Etapy: `DOWNLOADING → PROBING → ENCODING → UPLOADING → FINALIZING → DONE`. Procent (0-100) jest jeden dla całego zadania (pobranie 0-8, kodowanie 9-90: krótki pomiar głośności, potem jedno kodowanie całej drabinki, wgranie 90-99), ETA liczone z przepustowości kodowania (null, dopóki za mało danych).
- **Jedno kodowanie naraz** (CPX22 ma 2 vCPU): jeden worker, a `claim` odmawia, gdy jakieś zadanie ma świeży heartbeat (plus `pg_try_advisory_xact_lock`).
- **Idempotencja:** `idempotencyKey = "<originalId>:<n>"`; ponowne `enqueue` dla tego samego oryginału przy aktywnym zadaniu zwraca to zadanie; drugi plik tego samego filmu przy aktywnym zadaniu = błąd `ENCODE_ALREADY_ACTIVE`. Wynik: wersja HLS `v<N>` (nigdy nie nadpisujemy: cache krawędzi jest `immutable`).
- **Ponowienia:** 3 próby (`DEFAULT_MAX_ATTEMPTS`); błąd przejściowy (sieć, R2 5xx, ffmpeg zabity przez OOM, brak miejsca) po 1. próbie wraca do `QUEUED` za 1 min, po 2. za 5 min, po 3. zadanie kończy się `FAILED`. Trwałe (uszkodzony plik, brak obrazu, za długi, za duża rozdzielczość, walidacja wyniku) kończą zadanie od razu z `failureCode` i polskim opisem.
- **Heartbeat zadania** co 5 s (przy okazji sprawdzenie flagi anulowania). Zadanie `RUNNING` bez heartbeatu > 3 min (awaria, restart) jest cofane do `QUEUED` (albo `FAILED` po wyczerpaniu prób, `CANCELLED` gdy czekało anulowanie). Delikatne zatrzymanie kontenera (SIGTERM) oddaje zadanie do kolejki **bez zużycia próby**, ale kodowanie zaczyna się potem od zera (każdy deploy, który odtwarza kontener `encoder`, przerywa trwające kodowanie; zob. „Znane braki”).
- **Testy SQL kolejki** (`claimNext`, `requeueStale`, `markSucceeded`, `markFailedOrRetry`, `release`, `enqueue`) biegną na prawdziwym Postgresie w jobie CI `integration-postgres` (`tests/postgres/`, `vitest.postgres.config.ts`).
- **Anulowanie:** `QUEUED` od razu `CANCELLED`; `RUNNING` dostaje flagę, worker zabija ffmpeg, kasuje częściowy wynik w R2 i oznacza `CANCELLED`.
- **Ponowne kodowanie** = nowe zadanie (następna generacja i wersja HLS) dla aktywnego oryginału; stara wersja gra do chwili przełączenia trasy.

## 2. Worker

`scripts/video-worker.ts` (logika w `lib/modules/video-pipeline/`), uruchamiany jako **osobny kontener `encoder`** w `deploy/serwerek/docker-compose.yml` (obraz `polutek-worker:<sha>`, target `worker` w `Dockerfile`, budowany przez `deploy.sh` obok aplikacji). Dlaczego kontener, a nie jednostka systemd na hoście: ten sam pipeline wdrożeń i rollbacku co aplikacja (obraz = kod + zależności + ffmpeg w znanej wersji 8.0.1), izolacja i limity (`mem_limit 1500m`, `cpu_shares 256`, `nice 10` w środku), restart i logi tak samo jak reszta stosu, brak instalowania `node_modules` na hoście. Crony systemd (Next.js `/api/cron/*`) zostają bez zmian: to krótkie żądania HTTP, nie długie procesy.

Bezpieczeństwo workera: własny plik `worker.env` (tylko `DATABASE_URL`, `CLOUDFLARE_R2_*`, `NEXT_PUBLIC_R2_PUBLIC_HOST`; bez sekretów Stripe/auth), użytkownik `node`, brak portów.

Co robi dla zadania (`processEncodeJob`):

1. Zadanie z już działającym wynikiem (awaria między finalizacją a zapisem) kończy się od razu, bez ponownego kodowania i bez kasowania.
2. Sprawdza miejsce (`3 × rozmiar oryginału + 1 GiB`), pobiera oryginał do `/work/<jobId>/`.
3. `ffprobe`: wymaga obrazu (sam dźwięk = błąd trwały), odrzuca czas > 6 h i kadr > 7680×4320. Obsługuje obrót, przeplot (`bwdif`), zmienną liczbę klatek, brak ścieżki audio, nieparzyste wymiary i **HDR** (HLG/PQ, np. iPhone HDR/Dolby Vision 8.4): mapowanie tonów do SDR BT.709 (`zscale` + `tonemap=hable`, raz, w rozmiarze górnej rendycji).
4. `encode-hls.mjs` jako biblioteka (`encodeHls`): **jeden proces ffmpeg** dekoduje źródło raz i przez `split` zasila wszystkie rendycje (audio: loudnorm -16 LUFS raz, `asplit`). Drabinka to prostokąty 16:9 obrócone do orientacji źródła (1920×1080, 1280×720, 960×540, 640×360, 416×234), źródło wpisane w prostokąt, nigdy powiększane, `setsar=1`; pion 1080×1920 dostaje pełne 1080×1920, kino 1920×804 pełne 1920×804; rendycja prawie tak duża jak wyższa (>80% pikseli) jest pomijana. Rendycje ≤ 432p mają najwyżej 30 kl./s. H.264 High (poziom liczony z rozmiaru i kl./s), CMAF/fMP4, 6 s segmenty, IDR co 2 s w każdej rendycji (te same granice segmentów), własny master (`FRAME-RATE`, `CODECS`, `CLOSED-CAPTIONS=NONE`), plakat z górnej rendycji w 10% filmu, samokontrola wyniku. Od 2026-12-06 rendycje są **bez znaku wodnego** (adres WWW.PAWELPERFECT.COM to nakładka w odtwarzaczu; dawne wypalanie zostaje za przełącznikiem, zob. „Znak wodny” niżej). Preset z `HLS_PRESET` (domyślnie `slow`; `medium` ≈ 1,5-2× szybciej kosztem jakości/rozmiaru), `HLS_NICE` (domyślnie 10).
5. Wgrywa do `polutek-hls/videos/<videoId>/v/v<N>/…` po 4 pliki równolegle, **`master.m3u8` na końcu**, po uprzednim opróżnieniu prefiksu (poprzednia, niedokończona próba). Sprawdza, że master istnieje i liczba obiektów się zgadza.
6. Dopiero wtedy `VideoAsset(provider=SELF_HLS, READY, objectKey=videos/<id>/v/v<N>)` + aktywna trasa odtwarzania (`VideoPlaybackRouteService.activateRoute`). Jeśli film nie ma własnej miniatury (`/logo.png`), plakat staje się miniaturą; uzupełnia `duration`. Jeśli admin zaznaczył „opublikuj po przetworzeniu” (`Video.publishAfterAssetReady`), woła `attemptPublishAfterAssetReady` (blokady publikacji bez zmian: wymagają aktywnej trasy z gotowym assetem).

**Nigdy nie widać niepełnego wyniku:** dopóki asset i trasa nie istnieją, nic nie wskazuje na wgrane pliki, a master (punkt wejścia) idzie na końcu. Przy błędzie/anulowaniu/zatrzymaniu prefiks w R2 jest kasowany, katalog roboczy zawsze.

## 3. Konfiguracja (zmienne)

| Zmienna | Gdzie | Znaczenie |
|---|---|---|
| `DATABASE_URL` | worker.env | ta sama baza co aplikacja |
| `CLOUDFLARE_R2_ACCOUNT_ID`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` | app.env, worker.env | jeden token R2 z odczytem i zapisem na bucketach `polutek`, `polutek-hls`, thumbnails |
| `CLOUDFLARE_R2_BUCKET_VIDEO_ORIGINALS` | app.env, worker.env | `polutek` (prywatny, oryginały) |
| `CLOUDFLARE_R2_BUCKET_HLS` | app.env, worker.env, admin.env | `polutek-hls`. **Ustaw jawnie w `app.env`**: kasowanie wyników HLS robi cron aplikacji (job `VIDEO_ASSET_CLEANUP`); `scripts/validate-env.ts --mode=production` ostrzega, gdy brak |
| `VIDEO_WORKER_TEST_S3_ENDPOINT` | nigdzie na serwerze | hak testów (loopback S3, tylko `NODE_ENV=test`); ustawiony w produkcji = błąd walidacji env |
| `CLOUDFLARE_R2_BUCKET_THUMBNAILS_PRIVATE`, `NEXT_PUBLIC_R2_PUBLIC_HOST` | worker.env | miniatura z plakatu |
| `HLS_PRESET` (`slow`), `HLS_NICE` (`10`), `VIDEO_WORKER_WORK_DIR` (`/work`) | worker.env (opcjonalne) | |
| `HLS_WATERMARK_ENABLED` (domyślnie wyłączony), `HLS_WATERMARK_OPACITY` (`0.5`, zakres 0,1-1), `HLS_WATERMARK_SCALE` (`0.0423`, zakres 0,015-0,067) | worker.env (opcjonalne) | **dawny** wypalany znak wodny WWW.PAWELPERFECT.COM. Od 2026-12-06 domyślnie **wyłączony** (znak to nakładka w odtwarzaczu, §9); włącza go tylko `1`/`true`/`yes`/`on`, każda inna wartość albo brak zmiennej = bez znaku. Dawna zmienna `HLS_WATERMARK` (domyślnie włączony) nie jest już czytana. `HLS_WATERMARK_SCALE` = **wysokość** znaku jako ułamek krótszego boku rendycji (0,0423 = 46 px w 1080p); oba pokrętła działają tylko przy włączonym znaku. Zmiana działa po restarcie kontenera `encoder` i tylko dla nowych kodowań |

## 4. Diagnostyka: zadanie utknęło / nie rusza

```bash
ssh serwerek
cd /opt/serwerek/apps/polutek
docker compose ps encoder && docker compose logs --tail 100 encoder      # logi JSON, jedna linia = jedno zdarzenie
docker exec -i polutek-db-1 sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -c "select id, status, stage, \"progressPercent\", \"attemptCount\", \"failureCode\", left(\"failureReason\",80), \"heartbeatAt\", \"nextAttemptAt\" from \"VideoEncodeJob\" order by \"createdAt\" desc limit 10"'
df -h /opt/serwerek/data/video-work && ls -la /opt/serwerek/data/video-work
```

| Objaw | Przyczyna / co robić |
|---|---|
| Admin: „worker nie odpowiada” (przy `QUEUED`) | kontener nie działa: `docker compose up -d encoder` (albo `deploy.sh`); brak `worker.env`; zły obraz. Heartbeat workera to `AppSetting video_worker_heartbeat`, odświeżany między zadaniami (w trakcie długiego zadania patrz `heartbeatAt` zadania) |
| `QUEUED` z `nextAttemptAt` w przyszłości | czeka na ponowienie po błędzie przejściowym; `failureCode` mówi czemu (np. `DISK_FULL`, `TRANSIENT_ERROR`) |
| `RUNNING`, ale heartbeat stary | worker padł; po 3 min zadanie wróci do kolejki samo. Natychmiast: `docker compose restart encoder` |
| `FAILED` + `INVALID_MEDIA` / `NO_VIDEO_STREAM` | zły plik; wgraj inny. `TOO_LONG`, `TOO_LARGE_FRAME`: poza limitami |
| `FAILED` + `VALIDATION_FAILED` | wynik nie przeszedł samokontroli (szczegóły w `failureReason`); spróbuj „Zakoduj ponownie”, a jeśli powtarza się, zgłoś (to błąd enkodera dla tego źródła) |
| `FAILED` + `WORKER_LOST` | worker padał 3 razy w trakcie (np. OOM: wszystkie rendycje kodują się naraz w jednym procesie): `dmesg`/`docker inspect` na `OOMKilled`, zwiększ `mem_limit` albo użyj `HLS_PRESET=medium` |
| ffmpeg mieli wiecznie | normalne tempo to ok. 1-3× czasu rzeczywistego filmu (2 vCPU); ETA widać w adminie |

Ręczne awaryjne czyszczenie zadania: `update "VideoEncodeJob" set status='CANCELLED', "finishedAt"=now(), "workerId"=null where id='<id>';` (tylko gdy kontener jest zatrzymany).

**Restart workera:** `cd /opt/serwerek/apps/polutek && docker compose restart encoder` (bieżące zadanie wraca do kolejki bez zużycia próby i kodowanie startuje od nowa). Aktualizacja: zwykły `./deploy.sh <tag>`.

**Rollback:** `./deploy.sh <tag> --rollback` przywraca poprzedni obraz aplikacji **i** workera (`.previous-worker-image`). Samo zatrzymanie kodowania: `docker compose stop encoder` (zadania czekają w `QUEUED`, nic się nie psuje). Migracja `VideoEncodeJob` jest addytywna i zostaje.

## 5. Panel admina

- **Nowy film** (`/admin/videos`, "Nowy film"): źródło to tylko "Wgraj plik wideo" albo "szkic bez pliku". Nie ma wyboru Mux/Stream/YouTube/Vimeo/URL ani UID. Po zapisie szkicu plik jedzie od razu (komponent `VideoPipelinePanel`).
- **Szczegóły filmu -> Media** (`/admin/videos/<id>?tab=media`): karta uploadu (wybór pliku, wstrzymaj/wznów/anuluj, procent, części, prędkość, ETA, checkbox "opublikuj automatycznie po zakodowaniu") i karta "Przetwarzanie" (stan, etap, procent, ETA, próby, przyczyna błędu, ostrzeżenie "worker nie odpowiada", "Anuluj kodowanie", "Zakoduj ponownie", lista wersji HLS z usuwaniem; wersji, która gra opublikowany film, nie da się usunąć).
- Trasy: `GET /api/admin/videos/<id>/pipeline`, `POST .../pipeline/encode`, `DELETE .../pipeline/jobs/<jobId>`, `DELETE .../pipeline/assets/<assetId>`; usunięcie filmu kasuje też jego obiekty w R2 (oryginały i HLS, best-effort po udanym usunięciu z bazy).
- Publikacja: bez zmian (blokady `VideoPolicy.getPublicationBlockers`); film jest publikowalny dopiero, gdy worker utworzył asset `SELF_HLS` READY i aktywną trasę. "Opublikuj po zakodowaniu" używa `Video.publishAfterAssetReady`.
- Napisy: pola `subtitleUrlPl/En` (adres WebVTT, tylko `https://` albo ścieżka `/...`) trafiają wyłącznie do grywalnego planu odtwarzania i do odtwarzacza (`<Track>` Vidstacka, przycisk napisów w kontrolkach). Host pliku `.vtt` musi być w CSP `connect-src` (np. przez `ALLOWED_MEDIA_HOSTS`). Stare wiersze dostawców (Mux/Stream/Vimeo/YouTube) w bazie są ignorowane (usunięcie: osobny PR czyszczący).

## 6. Włączenie na serwerze (kolejność)

1. Scal PR-y, `deploy.sh <tag>` (migracje `VideoEncodeJob` i `VideoOriginal.upload*`, obraz `worker`).
2. CORS bucketa oryginałów: `npx wrangler r2 bucket cors set polutek --file scripts/hls/originals-cors.json` (potrzebny token Cloudflare z uprawnieniem do R2).
3. Upewnij się, że token R2 ma odczyt i zapis na `polutek`, `polutek-hls` i bucketach miniatur; w `app.env` muszą być `CLOUDFLARE_R2_BUCKET_VIDEO_ORIGINALS=polutek` i `CLOUDFLARE_R2_BUCKET_HLS=polutek-hls` (jawnie, patrz tabela w §3).
4. Na serwerze: `cd /opt/serwerek/apps/polutek && grep -E '^(DATABASE_URL|CLOUDFLARE_R2_|NEXT_PUBLIC_R2_PUBLIC_HOST)' app.env > worker.env && chmod 600 worker.env && mkdir -p /opt/serwerek/data/video-work && chown 1000:1000 /opt/serwerek/data/video-work`
5. `ENCODER_IMAGE=polutek-worker:<tag> docker compose up -d --no-deps encoder` (albo ponowny `./deploy.sh <tag>`), `docker compose logs -f encoder` ma pokazać `started`. `ai-log "enabled video encoder"`.
6. Test: nowy szkic, wgraj krótki plik, obserwuj Media -> Przetwarzanie.
7. Timer sprzątania uploadów: `cp deploy/serwerek/systemd/polutek-cron-abandon-stale-originals.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now polutek-cron-abandon-stale-originals.timer`.

## 7. Limity i uwagi

- Maks. rozmiar uploadu 10 GiB (`VIDEO_UPLOAD_MAX_BYTES`, sufit 50 GiB). Dysk 75 GB: w trakcie zadania `oryginał + wynik` (do ok. 2-3× oryginału), po zadaniu kasowane; wynik HLS w R2 (nie na dysku serwera).
- Kodowanie: jedno naraz; czas dla 1080p i długich filmów na 2 vCPU niezmierzony (pilot: krótkie klipy 720p); strona zwalnia o ok. 25% w tym czasie (SERWEREK.md §14). `HLS_PRESET=medium` przyspiesza. Pamięć: wszystkie enkodery x264 działają w jednym procesie; przy pierwszym długim 1080p sprawdź szczyt RAM (`docker stats`) względem `mem_limit 1500m`.
- Poprzednie oryginały zostają w R2 (status SUPERSEDED) do ręcznego sprzątania albo usunięcia filmu; nieaktywne wersje HLS do ręcznego usunięcia w panelu.
- Znane braki: deploy przerywa trwające kodowanie (restart od zera, bez zużycia próby); napisy i wiele ścieżek audio wewnątrz HLS, trick play (I-frame, storyboard).

## 8. Przekodowanie istniejących filmów (nowa drabinka)

Stare wersje grają dalej (te same zasady dostarczania). Nowa drabinka (dolna rendycja 234p, pełny pion, HDR) obejmuje film dopiero po przekodowaniu: **Szczegóły filmu -> Media -> Przetwarzanie -> „Zakoduj ponownie”** (koduje aktywny oryginał do nowej wersji `v<N+1>`, po weryfikacji trasa przełącza się sama, odtwarzacze w trakcie grają starą wersję do końca tokenu). Filmy po kolei (jedno kodowanie naraz). Gdy wynik jest dobry, starą wersję można usunąć w tej samej karcie. Filmy wgrane jeszcze ręcznie (bez wiersza `VideoOriginal`) nie mają czego przekodować: trzeba w karcie uploadu wgrać plik źródłowy.

## 9. Znak wodny

**Stan od 2026-12-06 (decyzja właściciela): znaku wodnego NIE wypalamy w plikach HLS.** Adres **WWW.PAWELPERFECT.COM** jest nakładką w odtwarzaczu (element DOM), w prawym dolnym rogu wideo tuż nad paskiem kontrolek (§9.1). Nowe kodowania powstają bez znaku (`HLS_WATERMARK_ENABLED` domyślnie wyłączony, `meta.json` zapisuje `"watermark": false`). Kod wypalania, PNG i testy zostają: dawny tryb włącza `HLS_WATERMARK_ENABLED=1` w `worker.env` albo `--watermark` w CLI (opis niżej, od „Zasób”).

**Konsekwencje (świadoma decyzja właściciela):** znak istnieje tylko w naszym odtwarzaczu. Kto pobierze segmenty HLS albo nagra obraz poza odtwarzaczem (np. zapisze sam element `<video>`), dostaje film bez znaku; nakładkę da się też ukryć narzędziami deweloperskimi przeglądarki. Zwykłe nagranie ekranu z odtwarzaczem obejmuje nakładkę. Oryginał w R2, plakat i miniatury były i są czyste.

**Istniejące filmy:** aktywne wersje 5 filmów mają jeszcze **wypalony** znak (prawy górny róg, wydania z 2026-12-04/05, [`WATERMARK-BACKFILL.md`](WATERMARK-BACKFILL.md)). Po wydaniu tej zmiany trzeba je przekodować („Zakoduj ponownie”, §8; worker bez `HLS_WATERMARK_ENABLED`), inaczej widz zobaczy oba napisy. Poprzednie wersje zostają jako okno cofnięcia.

### 9.1 Nakładka w odtwarzaczu

- **Gdzie:** `app/components/player/PlayerWatermark.tsx`, tekst ze stałej `PLAYER_WATERMARK_TEXT` w `lib/brand.ts` (nie tłumaczony), style w `app/globals.css` („Player watermark overlay”, zmienne `--pp-wm-*` na `.mc-controls`). Element jest dzieckiem `.mc-bottom` (pudełka paska kontrolek w `PolutekControls.tsx`), więc jedzie **tym samym transformem, czasem (0,36 s) i krzywą** co pasek; nie ma własnego stanu ani timerów: widoczność to `controlsVisible` Vidstacka (klasa `.mc-controls--visible`; w pauzie Vidstack trzyma kontrolki widoczne, więc napis jest nad nimi).
- **Kontrolki widoczne:** napis tuż nad wierszem ikon: linia bazowa liter ok. 9 px nad górą 20-pikselowych ikon (`0,7 × max(wielkość liter, 12,8 px)`; więcej tylko przy dużej wielkości zapasowej sprzed pierwszego pomiaru). Poprawka 2026-12-06 (właściciel: „za wysoko”): pierwsza wersja liczyła 4 px od górnej krawędzi wiersza do pudełka tekstu z interlinią 1,25, więc litery stały ok. 17 px nad ikonami; teraz odstępy liczone są do liter (interlinia 1, `--pp-wm-descent`).
- **Kontrolki schowane:** pasek zjeżdża w dół o swoją wysokość, a napis dostaje w tym samym czasie małe przesunięcie w górę, więc zatrzymuje się linią bazową ok. 7 px nad dolną krawędzią kadru (`0,55 × max(wielkość liter, 12,8 px)`; wcześniej `max(8px, 3% krótszego boku)` do pudełka, czyli ok. 13 px do liter). Pozycja liczona od góry pudełka paska, więc dolny padding i `safe-area-inset-bottom` nie podnoszą napisu. Wraca nad pasek razem z nim. `prefers-reduced-motion`: bez animacji.
- **Szerokość i wielkość (właściciel 2026-12-06, „w linii z kontrolkami”):** litery zajmują dokładnie szerokość prawej grupy kontrolek: lewa krawędź liter = lewa krawędź rysunku ikony głośności, prawa = prawa krawędź rysunku ostatniej ikony (pełny ekran). Liczy się rysunek (kształty SVG plus połowa grubości linii; dla plakietki jakości jej obrys), nie pole przycisku. Logika w `app/components/player/watermark-fit.ts` (czysta, testy jednostkowe), pomiar w `PlayerWatermark.tsx`: szerokość liter z `canvas.measureText` (krawędzie rysunku liter plus `letter-spacing`), dopasowanie przy montażu i ponownie przez `ResizeObserver` (odtwarzacz, grupa), `MutationObserver` (pojawiające się przyciski: napisy, PiP, plakietka jakości) i wczytanie fontu. Wynik idzie do zmiennych `--pp-wm-fit-font` i `--pp-wm-fit-right` na `.mc-controls` (`style.setProperty`, zgodne z CSP); suwak głośności rozwijany po najechaniu nie zmienia dopasowania (liczona jest pozycja spoczynkowa ikony). Wielkość: od 9 px (minimum) do `clamp(10px, 1,8% szerokości, 32px)` (maksimum); przy 708 px w Chrome z PiP ok. 12,2 px, bez PiP ok. 9,5 px. Gdy grupa jest węższa niż napis przy 9 px (telefon 375 px), napis ma 9 px i jest wyrównany do prawej krawędzi grupy (wystaje w lewo). Pozycja pozioma jest ta sama przy kontrolkach widocznych i schowanych (pasek przesuwa się tylko w pionie). Przed pierwszym pomiarem i gdy nie ma czego zmierzyć działa zapas z CSS: `clamp(10px, 1,8cqw, 32px)` (jednostki `cqw` względem `.mc-controls`, `container-type: size`) i prawa krawędź `max(10px, pad-x + (przycisk - 20px)/2)`.
- **Duży odtwarzacz i pełny ekran (właściciel 2026-12-07, „w pełnym ekranie napis ma być większy”):** grupa ikon nie rośnie z ekranem, więc dopasowanie do niej dawało w pełnym ekranie 1920×1080 ok. 12 px liter (przed 2026-12-06 było 32 px). Gdy odtwarzacz ma **co najmniej 1200 px szerokości** albo jest **w pełnym ekranie przy myszy** (`pointer: fine`; telefon w poziomie w pełnym ekranie zostaje przy dopasowaniu do grupy), wielkość liter idzie za **wysokością** odtwarzacza: `min(32 px, 2,5% wysokości)` (27 px przy 1080 px), nigdy mniej niż wielkość dopasowana do grupy i nigdy więcej niż maksimum z szerokości (`clamp(10px, 1,8%, 32px)`, ważne np. na monitorze pionowym). Prawa krawędź liter zostaje na prawej krawędzi ikony pełnego ekranu, napis wystaje w lewo poza grupę (kosztem wyrównania do ikony głośności). Stałe i logika: `isWideWatermark`, `watermarkWideFontPx`, parametr `floorFont` w `fitWatermark` (`watermark-fit.ts`). Odstępy pionowe rosną proporcjonalnie (te same współczynniki 0,7 i 0,55 wielkości liter: przy 27 px ok. 19 px nad ikonami i ok. 15 px nad krawędzią po schowaniu). Takie litery sięgają nad pasek postępu, więc przy widocznych kontrolkach napis jest podnoszony nad dymek czasu jadący nad suwakiem (linia bazowa 6 px nad górą dymka; `chipClearanceGap`, zmienna `--pp-wm-fit-clear`, wliczana w `--pp-wm-gap-visible` jako `max(...)`), tylko gdy lewa krawędź liter jest na lewo od prawego końca paska postępu. Pozycja spoczynkowa po schowaniu kontrolek się nie zmienia, pozycja pozioma jest ta sama w obu stanach. Okno (708 px) i telefon bez zmian. Wejście i wyjście z pełnego ekranu przelicza wynik (`ResizeObserver` plus `fullscreenchange`).
- **Wysokość paska kontrolek (właściciel 2026-12-06, „cały dolny pasek za wysoko”):** na komputerze wiersz 36 px (było 40 px) bez dolnego paddingu (było 6 px), więc ikony stoją 8 px nad dolną krawędzią kadru (było 16 px). Telefon (≤ 640 px) bez zmian: wiersz 36 px, 1 px paddingu plus `safe-area-inset-bottom` (pasek gestów), ikony ok. 9 px nad krawędzią; ekrany dotykowe szersze niż 640 px mają nadal wiersz 44 px (bez paddingu: ikony 12 px nad krawędzią, było 18 px). Przy zaokrąglonych rogach (16 px) ikona odtwarzania zostaje wewnątrz łuku.
- **Bezpieczeństwo interakcji:** `pointer-events:none`, `user-select:none`, `aria-hidden`; w DOM stoi przed wierszem kontrolek, więc menu (jakość, napisy, rozdziały) i dymek czasu malują się nad nim.
- **Napisy do filmu:** warstwa napisów (`vds-captions`) jest w tym samym kontenerze `.mc-controls` i zawsze stoi **nad** adresem (4 px nad górną krawędzią napisu w obu stanach; wzory w `app/globals.css` przy `.vds-captions`). Napisy są wyśrodkowane, adres w prawym rogu; podnosimy napisy, a nie przesuwamy adresu, bo adres ma stać jak na obrazie referencyjnym właściciela.
- **Testy:** `tests/unit/player/player-watermark.test.tsx` (tekst, `aria-hidden`, pozycja w DOM, klasa zależna od `controlsVisible`, reguły CSS), `tests/unit/hls/encode-hls-watermark.test.ts` i `encode-hls.ffmpeg.test.ts` (domyślnie bez znaku w klatce, z przełącznikiem ze znakiem).

### 9.2 Dawny wypalany znak (za przełącznikiem)

Historia: polecenie właściciela 2026-12-03 (znak w prawym górnym rogu), od 2026-12-05 napis WWW.PAWELPERFECT.COM (wcześniej POLUTEK.COM); do 2026-12-06 wypalany domyślnie. Opis poniżej dotyczy trybu włączanego przełącznikiem.

- **Zasób:** `scripts/hls/assets/watermark.png` (2245×178 px, ok. 12,6:1, przezroczysty) i `.svg`, generowane przez `scripts/brand/generate-watermark.mjs` (`node scripts/brand/generate-watermark.mjs`; test pilnuje, że SVG w repo = wynik generatora). To osobny napis, nie zamrożone logo z [`brand-and-ui.md`](../architecture/brand-and-ui.md): czysta geometria (linie i łuki z zaokrąglonymi końcami, jak zaokrąglony krój marki; litery W, A, R, F dorysowane 2026-12-05 w tym samym stylu co dawne POLUTEK.COM: ta sama grubość, wysokość, odstępy i otoczka), bez czcionki, białe litery z miękką ciemną otoczką, więc czyta się na jasnym i ciemnym obrazie. Plik leży w `scripts/`, bo obraz `worker` kopiuje `scripts/` (a nie `public/`).
- **ffmpeg** (`buildFilterGraph` w `scripts/hls/encode-hls.mjs`, wciąż jeden proces na całą drabinkę): PNG to drugie wejście (`-i`, jedna klatka powtarzana przez `overlay=eof_action=repeat`). Przezroczystość raz: `[1:v:0]format=rgba,colorchannelmixer=aa=0.5,split=N` (`overlay` nie ma opcji alfa). W każdej rendycji: najpierw jej własne `scale` źródła, potem `scale` znaku do rozmiaru tej rendycji i `overlay=x=…:y=…:format=yuv420`. Znak jest więc ostry w każdej rendycji (skalowany z dużego PNG, a nie razem z obrazem), a przełączenie jakości (ABR) nie zmienia jego pozycji ani wielkości. Pozycje i rozmiary liczy w JS `watermarkPlacement()` z wymiarów rendycji (znamy je z `planLadder`), bez `scale2ref` (przestarzały w ffmpeg 7+).
- **Wymiary** (względem krótszego boku rendycji, więc pion i kino mają te same litery co 16:9): **wysokość znaku 4,23% krótszego boku** (46 px w 1080p, 30 px w 720p, 10 px w 234p; litery ok. 70% tej wysokości). To ta sama wysokość liter, którą właściciel zaakceptował 2026-12-04 dla POLUTEK.COM (wtedy 28,5% krótszego boku szerokości przy proporcjach 6,74:1; pierwsze 19% / 10,5% było za małe). Jedna stała `WATERMARK_DEFAULTS.heightPerShortSide`, w workerze `HLS_WATERMARK_SCALE`, w CLI `--watermark-scale`. Szerokość wynika z proporcji PNG, więc dłuższy napis WWW.PAWELPERFECT.COM zajmuje **ok. 30% szerokości kadru 16:9** (było ok. 16%). Najmniej 9 px wysokości (`minHeight`), najwyżej **45% szerokości kadru** (`maxWidthShare`): ten limit działa tylko w pionie 9:16, gdzie znak o pełnej wysokości miałby ok. 54% szerokości, więc tam cały znak jest pomniejszony do ok. 83% (38 zamiast 46 px w 1080×1920); w 16:9 i w kinie limit nie działa. Nieprzezroczystość 0,5. **Odstęp od rogu** (decyzje właściciela 2026-12-04: najpierw 55 px było za daleko, potem 1,6% / 17 px w odtwarzaczu z zaokrąglonymi rogami (ok. 708×397 px) dawało ok. 7 px i wyglądało na przyklejone do krawędzi): **widoczne litery** stoją **3% krótszego boku** od góry i od prawej (`edgeGapPerShortSide`; 32 px w 1080p, 22 px w 720p, najmniej 8 px, `minEdgeGap`), niezależnie od rozmiaru znaku i od limitu szerokości. W odtwarzaczu 708×397 to ok. 12-13 px od krawędzi. PNG ma wokół liter miejsce na otoczkę (21 ze 142 jednostek rysunku z każdej strony, w PNG 26-27 ze 178 px; `letterInsetPerHeight`, test sprawdza to na pliku z repo), więc ramka obrazka stoi o tyle bliżej krawędzi niż litery. Przesunięcia są parzyste (4:2:0), więc odstęp może się różnić o 1 px.

  | Jakość | Kadr 16:9 | Ramka PNG (szer.×wys.), pozycja | % szerokości | Litery od góry / prawej (zmierzone) | Wysokość liter (zmierzona) | Kadr 9:16 | Ramka, pozycja | % szerokości |
  |---|---|---|---|---|---|---|---|---|
  | 1080p | 1920×1080 | 580×46 w (1314, 26) | 30,2% | 33 / 33 px | 32 px | 1080×1920 | 479×38 w (574, 26) | 44,4% |
  | 720p | 1280×720 | 378×30 w (884, 18) | 29,5% | 23 / 23 px | 20-22 px | 720×1280 | 315×25 w (386, 18) | 43,8% |
  | 540p | 960×540 | 290×23 w (658, 12) | 30,2% | 16 / 16 px | 16 px | 540×960 | 240×19 w (286, 14) | 44,4% |
  | 480p (źródło 480p) | 854×480 | 252×20 w (590, 12) | 29,5% | ok. 15 / 15 px (wyliczone) | ok. 14 px (wyliczone) | 480×854 | 214×17 w (254, 12) | 44,6% |
  | 360p | 640×360 | 189×15 w (442, 8) | 29,5% | ok. 10 / 11 px | ok. 11 px | 360×640 | 151×12 w (200, 10) | 41,9% |
  | 234p | 416×234 | 126×10 w (284, 6) | 30,3% | ok. 8 / 8 px | ok. 7 px | 234×416 | 101×8 w (126, 6) | 43,2% |

  „Zmierzone” (2026-12-05, obraz `polutek-worker`, oryginał `dla-patronow`, gałąź `feat/watermark-text-pawelperfect`): ten sam oryginał zakodowany raz ze znakiem i raz bez, na tych samych 9 klatkach rzędy i kolumny wyraźnie jaśniejsze niż bez znaku (mediana; 1080p-540p na każdej klatce tak samo ±1 px). W 360p i 234p szum kodeka na ruchomej wodzie zagłusza różnicę, więc tam odczyt z powiększonej klatki („ok.”). Test: `tests/unit/hls/encode-hls-watermark.test.ts` (napis, proporcje PNG, pozycje i widoczny odstęp w każdej rendycji, limit 45% w pionie, wcięcie liter w PNG, pokrętło rozmiaru, zmienne środowiskowe) i `encode-hls.ffmpeg.test.ts` (prawdziwy ffmpeg: znak 378×30 w 720p wypełnia pole, litery ok. 22 px od góry i prawej i ok. 21 px wysokości, plakat czysty).
- **Odtwarzacz (dawny tryb):** gdyby włączyć wypalanie, znak w prawym górnym rogu pojawi się obok nakładki z §9.1 (dwa napisy).
- **Koszt:** test dymny (8 s 1080p, preset `slow`, 2 CPU, ffmpeg 8.0.1 z obrazu `worker`): czas kodowania +3,5%, rozmiar +1,7% na prawie gładkim obrazie (najgorszy przypadek względny; na zwykłym filmie mniej). Bez GPU: wszystko na CPU, jak reszta kodowania.
- **Plakat i miniatury nigdy nie mają znaku** (decyzja właściciela 2026-12-03). `poster.jpg` to klatka z **czystego oryginału** (`buildPosterArgs`: to samo usuwanie przeplotu, tone mapping i skala co górna rendycja, bez nakładki), a nie z zakodowanej rendycji. Miniatura z plakatu powstaje tylko dla filmów bez własnej miniatury (`finalize-self-hls.ts`), więc przekodowanie nie nadpisuje istniejących miniatur. Testy: `encode-hls-watermark.test.ts` (polecenie ffmpeg plakatu bez PNG i `overlay`) i `encode-hls.ffmpeg.test.ts` (czarny klip: w rendycji róg jasny, na plakacie czarny).
- **Przełącznik:** `HLS_WATERMARK_ENABLED=1` (także `true`/`yes`/`on`) w `worker.env` włącza wypalanie; brak zmiennej albo inna wartość = bez znaku (od 2026-12-06; dawne `HLS_WATERMARK` nie jest czytane). `HLS_WATERMARK_OPACITY` (0,1-1, domyślnie 0,5), `HLS_WATERMARK_SCALE` (wysokość znaku / krótszy bok, 0,015-0,067, domyślnie 0,0423; śmieciowa wartość = domyślna) działają tylko przy włączonym znaku; zmiana po `docker compose up -d encoder` i tylko dla nowych kodowań. CLI: domyślnie bez znaku; `node scripts/hls/encode-hls.mjs … --watermark` (dawny znak), `--watermark-opacity 0.4 --watermark-scale 0.0423` (też włączają), `--no-watermark`. `meta.json` wyniku zapisuje `"watermark": false` albo ustawienia (`enabled`, `opacity`, `scale`) i pozycje znaku.
- **Istniejące filmy:** zob. początek §9 (aktywne wersje mają jeszcze wypalony znak; zdjęcie = przekodowanie bez przełącznika). Historia wypalania: [`WATERMARK-BACKFILL.md`](WATERMARK-BACKFILL.md).
