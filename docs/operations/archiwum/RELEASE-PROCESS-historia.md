# RELEASE-PROCESS.md: historia (archiwum)

Fragmenty wyjęte z [`../RELEASE-PROCESS.md`](../RELEASE-PROCESS.md) 2026-12-02. To zapis historyczny: kroki zostały
wykonane, stany i liczby są z dnia zapisu. Bieżący stan narzędzi: [`../RELEASE-PROCESS.md`](../RELEASE-PROCESS.md),
„Stan narzędzi na serwerze (stan faktyczny)”.

## Nagłówek dokumentu przed porządkiem (stan 2026-12-01)

Stan 2026-12-01: **standardowa droga wydań.** Wydania z 2026-11-30 i 2026-12-01 mają manifesty zbudowane tym procesem (`/opt/serwerek/releases/<tag>/manifest.json`); narzędzia K06-P5..P7 (ledger, kotwica, obowiązkowy raport CI) są w `main`, a na serwerze czekają na instalację (rozdział „Wdrożenie K06-P7 na serwerze”). Stary
`/opt/serwerek/apps/polutek/deploy.sh` zostaje na zawsze jako **tryb awaryjny**. Podstawa:
audyt wydań AUDYT-1-WYDANIA (plik roboczy poza repo) (wariant A: maszyna tymczasowa, bez rejestru, bez GHCR, bez GitHub Actions).

## Wdrożenie K06-P7 na serwerze (wykonane 2026-12-01)

Stan 1.12.2026: na serwerze są narzędzia sprzed K06-P5 (bez `ledger.mjs`), ledgera jeszcze nie ma, manifesty:
`8095fe4e-b2611301809`, `330b2eda-b2611301821`, `6a84fc0e-b2612011245` (`6511781c-b2611301755` usunięty przy sprzątaniu).
Kroki (root, nic nie restartuje kontenerów i nie rusza bazy):

```bash
rm -rf /tmp/k06p7 && mkdir /tmp/k06p7 \
  && git -C /opt/serwerek/releases/repo.git fetch -q origin && git -C /opt/serwerek/releases/repo.git archive origin/main deploy/release | tar -x -C /tmp/k06p7
/tmp/k06p7/deploy/release/release-install.sh          # kopia starych narzędzi, nowe narzędzia, pusty ledger, chattr +a
T=/opt/serwerek/releases/tools/deploy/release
for tag in 8095fe4e-b2611301809 330b2eda-b2611301821 6a84fc0e-b2612011245; do   # od najstarszego
  $T/release-ledger.sh adopt /opt/serwerek/releases/$tag/manifest.json "sprzed ledgera (K06-P5/P7)"
done
$T/release-ledger.sh status && $T/release-ledger.sh anchor-check
$T/release-deploy.sh /opt/serwerek/releases/6a84fc0e-b2612011245/manifest.json --check   # tylko podgląd
rm -rf /tmp/k06p7
```

Oczekiwane: trzy wiersze `adopt` (seq 1-3), `anchor: e0001-0000000N-... stored in R2` po każdym, `lsattr` z `a`,
`--check` z `"type":"adopt"` i `anchor: local head = R2 anchor`. Manifest, który nie przejdzie kontroli `.sha256`, nie
zostanie dopisany (komunikat `does not match its .sha256 sidecar`): zostaje tylko do rollbacku.

Stan po wykonaniu (sprawdzone 2026-12-02): narzędzia z commita `95941e5d`, ledger z wpisami `adopt`, `build`, `deploy`, kotwica zgodna.
Te same kroki przydadzą się przy przenosinach na nowy serwer (zamiast `adopt` starych manifestów zwykle wystarczy nowa budowa).

## Plan wdrożenia procesu (6 etapów z audytu), stan 2026-12-01

| Etap | Co | Stan |
|---|---|---|
| 0. Porządek dysku | `src-before-*`, build cache, wykluczenia w `backup.sh` | do zrobienia |
| 1. Infrastruktura | osobny projekt Hetzner + token tylko do niego, timer `release-gc.sh` co 30 min | do decyzji (dziś token widzi też serwer produkcyjny) |
| 2. Kod | `deploy/release/*` w `main` (K06-P1..P7), stary `deploy.sh` bez zmian | **zrobione** |
| 3. Próby bez produkcji | pełna budowa `main` na maszynie, próbne wdrożenie na tej maszynie (kopia compose i bazy), rollback, zerwanie SSH, brak miejsca | częściowo (T3, tabela niżej) |
| 4. Wydanie bazowe | ten sam commit, który już działa, przez `release-deploy.sh` (bez migracji), w nocy | za nami (manifesty z 2026-11-30; szczegóły w `ai-log` na serwerze) |
| 5. Pierwsze prawdziwe wydanie | najmniejszy pakiet; migracje wideo z `RD_DRAIN_ENCODER=1` | za nami (2026-11-30 / 2026-12-01) |
| 6. Wygaszenie starego | po ok. 4 tyg. i ≥ 5 udanych wydaniach `deploy.sh` zostaje tylko jako tryb awaryjny | później |

## Testy T1–T14 (z audytu) i wyniki

Próba 24.11.2026: dwa uruchomienia `release-build.sh HEAD --probe` (maszyna cpx22, mały obraz alpine).

| # | Test | Wynik |
|---|---|---|
| T1 | `docker save` na maszynie → `docker load` na serwerze: ID i etykiety identyczne (containerd, Docker 29.8.2) | **częściowo OK**: mały obraz `release-probe:test` (3,6 MB po kompresji) ma identyczne ID i etykietę revision. Obie strony: Docker 29.8.2, magazyn containerd. Duże obrazy jeszcze nie testowane. |
| T2 | Weryfikacja dowodu bez atrap | **częściowo OK**: `manifest.mjs create` porównał prawdziwe `docker image inspect` z obu stron. `verify` na pełnym wydaniu jeszcze nie testowany. |
| T3 | Pełna budowa `main` na maszynie: czas, koszt | **OK z poprawką** (24.11.2026, gałąź wideo `ef637d9b`, cpx32, `RB_NO_LOAD=1`): budowa 4 obrazów przechodzi. cloud-init 84 s, npm ci 49 s, obrazy 356 s (app 144 s, w tym `next build` 57 s; worker 157 s), zapis+zstd 19 s, 844 MB do przesłania; szczyt RAM 3,5 GB z 7,7 GB, bez swapu; maszyna żyła 671 s, 0,013 € proporcjonalnie, 0,071 € rozliczone. Znaleziony błąd: `stop_watchdog` pod `set -e` kończył każdą udaną budowę kodem 143 bez manifestu (poprawione w `fix/release-process-t3`). |
| T4 | Próbne wdrożenie na maszynie, zepsuty obraz → rollback, pierwsze wdrożenie bez poprzedniego dowodu | nie testowano |
| T5 | Zerwanie SSH w trakcie | **częściowo**: obie próby szły w tle (`setsid nohup` + log). Samego zerwania SSH nie symulowano. |
| T6 | Brak miejsca | nie testowano (kontrola `df` jest w obu skryptach) |
| T7 | Migracje K16/K19/K24 na kopii bazy | nie testowano |
| T8 | Odsączenie encodera | nie testowano (`RD_DRAIN_ENCODER=1`) |
| T9 | Worker `hls-edge`: stary i nowy format adresu | poza zakresem tego etapu |
| T10 | Sprzątanie po 4 wydaniach | nie testowano |
| T11 | Ręczne `docker compose up -d` z `.env` | nie testowano |
| T12 | Odtworzenie bez GitHuba | nie testowano |
| T13 | Obciążenie produkcji przy `docker load` workera 2,5 GB | nie testowano. Uwaga: `ionice`/`nice` działa tylko na kliencie, nie na demonie Dockera |
| T14 | Wydanie bazowe i rollback na produkcji | nie testowano |
| dod. | Sprzątanie przy awarii: watchdog TTL=1 min w trakcie startu maszyny | **OK**: maszyna, firewall i klucz skasowane, skrypt zakończony kodem 143, blokada zwolniona |

Zmierzone (pierwsza próba): utworzenie maszyny 10 s, SSH i cloud-init z Dockerem 54 s, budowa obrazu i przesył 5 s,
skasowanie 12 s. Maszyna żyła 82 s, cały skrypt 87 s. Koszt: 0,0009 € proporcjonalnie, rozliczone 0,039 €
(1 rozpoczęta godzina cpx22). Druga próba (awaryjna): 90 s, 0,039 €. Po obu próbach w API Hetzner jest dokładnie to
samo co przed nimi: 1 serwer (produkcja), 2 klucze SSH, 0 firewalli, wolumenów, floating IP i snapshotów,
2 przypisane primary IP.
