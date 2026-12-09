# Lokalne CI (`scripts/ops/local-ci.mjs`)

Przed scaleniem te same bramki co w `.github/workflows/ci.yml` (i kilka dodatkowych) uruchamiamy lokalnie (Windows lub Linux, Node 22, bez dodatkowych zależności). Od 2026-11-24 GitHub Actions `ci.yml` niezależnie sprawdza każdy PR do `main` ([`CI.md`](CI.md)); lokalne CI zostaje obowiązkowe, bo jego raport jest wymagany do zbudowania wydania. Bramka `ci-parity` pilnuje, żeby każdy jednoliniowy krok `run:` z `ci.yml` miał odpowiednik tutaj.

> Bieg z `--build`/`--full` na drzewie z niezatwierdzonymi zmianami (np. `next-env.d.ts` po poprzednim buildzie) kończy się od razu
> błędem (kod 2) zamiast po 15 minutach raportem `dirty:true`. `--allow-dirty` pozwala, ale raport nie nadaje się do wydania.
> Po udanym buildzie na czystym drzewie `next-env.d.ts` jest przywracany automatycznie. Dla wydań bez ryzyka (frontend, tekst, CSS,
> docs) bramką może być zielone CI z GitHuba: [RELEASE-PROCESS.md](RELEASE-PROCESS.md), „Szybka ścieżka”.

## Użycie

```bash
npm ci                                   # raz, po każdej zmianie package-lock.json
node scripts/ops/local-ci.mjs            # bramki dla zmian względem origin/main
node scripts/ops/local-ci.mjs --full     # wszystko: lint całości, cały zestaw testów, build, admin build
node scripts/ops/local-ci.mjs --list     # lista bramek i odpowiadających im kroków ci.yml
node scripts/ops/local-ci.mjs --only=unit,lint      # wybrane bramki (+ ich zależności)
```

Opcje: `--all` (eslint całego repo), `--unit-full` (cały zestaw Vitest), `--build` (next build + admin build), `--coverage` (testy z `--coverage`, jak job `tests/coverage`), `--strict` (brak Dockera, sieci lub ffmpeg to FAIL zamiast SKIP), `--skip=a,b`, `--base=<ref>` (domyślnie `origin/main`; zrób `git fetch` wcześniej), `--jobs=<n>` (sloty CPU, domyślnie liczba rdzeni). <!-- docs-check:ignore -->

Wynik: tabela `bramka / wynik / czas / przyczyna`, kod wyjścia 0 tylko wtedy, gdy każda wymagana bramka ma PASS (SKIP z braku narzędzia nie blokuje, chyba że `--strict`). Raport z hashem HEAD: `.claude/local-ci-last.json` i `.claude/local-ci-last.md`, pełne wyjście każdej bramki: `.claude/local-ci-logs/<bramka>.log` (wszystko w `.gitignore`).

## Celowane testy krytyczne

`npm run test:critical-path` uruchamia procesowe testy `tests/unit/operations/verify-restored-database-process.test.ts` (prawdziwy skrypt kontroli odtworzonej bazy w osobnych procesach, [`RESTORE-VERIFICATION.md`](RESTORE-VERIFICATION.md)) oraz `tests/integration/launch-candidate-critical-path.test.ts`. (Wcześniej skrypt wskazywał nieistniejący plik testu.) Zestaw używa jawnych atrap DB i nie zastępuje testów PostgreSQL (`tests/postgres/`) ani pełnego E2E.

## Budowanie i warunki wydania

Obie konfiguracje Next (`next.config.mjs`, `apps/admin/next.config.mjs`) mają `typescript.ignoreBuildErrors=false`. Błąd typu blokuje budowę strony lub panelu również w Dockerze. Nie naprawiać takiej porażki przez ponowne wyłączenie kontroli; rozstrzygnąć przyczynę, także brak prawdziwego wygenerowanego klienta Prisma.

Kontekst budowy obrazu nie zawiera `tests/` ani `docs/` (`.dockerignore`), więc build sprawdza typy kodu aplikacji, nie testów. Lokalny `next build` w pełnym repo sprawdza też testy (`tsconfig.json` je obejmuje) i może zgłosić błędy, których obraz nie zobaczy; typy testów pilnuje bramka `typecheck-all` (zielona od 2026-12-01, #2160; jej PASS jest wymagany w raporcie do wydania).

Ta kontrola nie zastępuje istniejących testów, lint i bramek lokalnego CI. Raport ma `head` i `tree` (drzewo git HEAD). Proces wydań wiąże go z obrazami i od K06-P7 **wymaga** go: `release-build.sh <sha>` nie zbuduje pełnego wydania bez raportu, który przeszedł, był robiony na czystym worktree, na tym samym drzewie co wydawany commit, bez `--only`/`--skip` i z PASS na każdej bramce wydania (lista i wyjątek awaryjny `RB_ALLOW_NO_CI=1`: `docs/operations/RELEASE-PROCESS.md`, „Obowiązkowy raport lokalnego CI”). Wynik trafia do `gates.local_ci` manifestu. Raport podaje się jako `RB_CI_REPORT=<plik>` albo kładzie na serwerze w `/opt/serwerek/releases/ci-reports/<drzewo>.json`.

## Scalanie bez GitHub Actions

```bash
LOCAL_CI=1 scripts/ops/mergedeploy.sh <PR> <gałąź> <prefiks-tagu> --no-deploy
LOCAL_CI=1 LOCAL_CI_ARGS="--full" scripts/ops/mergedeploy.sh <PR> <gałąź> <prefiks-tagu> --no-deploy   # domyślnie LOCAL_CI_ARGS=--build
```

**Przy normalnym wydaniu zawsze `--no-deploy`.** Bez tej flagi skrypt po scaleniu uruchamia na serwerze awaryjny
`deploy/serwerek/deploy.sh`, który buduje obrazy NA produkcji, z pominięciem manifestu, ledgera i raportu CI
([`SERWEREK.md`](SERWEREK.md) §7, tryb awaryjny). Wdrożenie robi proces wydań: `release-build.sh`, potem
`release-deploy.sh` ([`RELEASE-PROCESS.md`](RELEASE-PROCESS.md), [`START.md`](START.md) rozdz. 2). Domyślne zachowanie
skryptu (deploy bez flagi) zostało bez zmian, więc flagę trzeba podać jawnie.

Skrypt pobiera `origin/<gałąź>` i `origin/main`, sprawdza, że PR wskazuje dokładnie ten commit, i uruchamia lokalne CI na gałęzi scalonej z `origin/main` (tak jak `pull_request` w GitHubie testuje commit scalenia):

- w bieżącym katalogu, jeśli jest czysty, stoi na tym samym commicie i zawiera już `origin/main`;
- w przeciwnym razie w tymczasowym `git worktree` z własnym `npm ci` (kilka minut i ok. 1,5 GB na czas przebiegu; worktree jest usuwany na końcu).

Scala tylko przy PASS (`gh pr merge --squash --admin --match-head-commit <sha>`, więc nowszy push do PR nie zostanie scalony bez testu), a tabela wyników trafia do opisu scalenia. Raport jest zachowywany w `.claude/local-ci-reports/<drzewo>.json` (i `.md`; katalog `CI_REPORT_DIR`, w `.gitignore`), bo tymczasowy worktree znika. Po scaleniu, gdy `origin/main` ma dokładnie testowane drzewo, skrypt wysyła raport na serwer do `/opt/serwerek/releases/ci-reports/<drzewo>.json` (`CI_REPORT_UPLOAD=0` wyłącza; nieudana wysyłka tylko ostrzega), gdzie `release-build.sh` znajdzie go sam. Inne drzewo na `main` (ktoś scalił w międzyczasie) = raport nie pasuje, trzeba uruchomić lokalne CI na `main`. Dotychczasowe tryby bez zmian: domyślnie czekanie na CI GitHuba, `SKIP_CI=1` bez sprawdzeń.

## Bramki

| Bramka | Odpowiednik w ci.yml | Uwagi |
|---|---|---|
| `prisma` | Prisma validation/generation | pierwsza; testy i typecheck czekają na wygenerowanego klienta |
| `ci-parity` | (nowa) | FAIL, gdy ci.yml ma krok `run:`, którego local-ci nie odwzorowuje; zmienne `env:` czytane wprost z ci.yml |
| `migrations` | część integration-postgres | UTF-8 bez BOM; nowe migracje: nazwa `<14 cyfr>_<snake_case>`, znacznik późniejszy niż ostatnia migracja na bazie, tylko operacje addytywne (migracja czyszcząca zatwierdzona przez właściciela musi mieć komentarz `-- local-ci: allow-destructive <powód>`); istniejących migracji nie wolno edytować ani usuwać |
| `unit` | tests/coverage | domyślnie `vitest related` dla zmienionych źródeł i testów + wszystkie testy czytające źródła jako tekst (graf importów ich nie widzi); cały zestaw przy `--full`/`--unit-full` albo zmianie `package*.json`, `vitest*.config.*`, `tsconfig*.json`, `tests/setup.ts`, `prisma/schema.prisma`; pokrycie tylko z `--coverage` | <!-- docs-check:ignore -->
| `typecheck` | typecheck | `tsc -p tsconfig.typecheck.json --noEmit` |
| `typecheck-all` | (nowa) | `tsc -p tsconfig.json --noEmit` na całym repo razem z testami (CI ich nie sprawdza); każdy błąd, także w `.next/`, daje FAIL (stary build: usuń `.next`) |
| `lint` | lint | eslint zmienionych plików (z cache w `.claude/local-ci-cache/`, wynik jak bez cache); całe repo przy `--all`/`--full` albo zmianie `eslint.config.mjs`, `package*.json`, `tsconfig.json` |
| `architecture`, `hotspots`, `strict-escapes` | jak w CI | |
| `env` | environment validation | `validate-env --mode=production` na fikcyjnych wartościach z ci.yml |
| `audit` | npm audit/security | `scripts/audit-high.mjs` (zależności produkcyjne); SKIP bez sieci |
| `postgres` | integration-postgres | tymczasowy kontener `postgres:17` (jak CI i produkcja; inna wersja: `LOCAL_CI_PG_IMAGE`) na losowym porcie, `migrate deploy`, `db:smoke`, `vitest.postgres.config.ts`; SKIP bez Dockera |
| `encode-smoke` | encode-smoke (ffmpeg) | SKIP bez `ffmpeg`/`ffprobe` w PATH |
| `build`, `admin-build` | build, admin build | tylko z `--build`/`--full` (zostawiają `.next/`, ok. 1 GB) |

Równoległość: każda bramka zajmuje „sloty” CPU (Vitest: rdzenie − 1 i tyle samo wątków, tsc/eslint/skrypty: 1, build: cała maszyna), więc obok Vitesta biegnie jedna lżejsza bramka. Procesy potomne dostają zmienne z ci.yml (fikcyjne sekrety, `DATABASE_URL` na localhost) i `CI=true`; prawdziwe sekrety z lokalnego `.env` nie są używane.

## Różnice względem CI GitHuba

- Node: lokalny (na maszynie właściciela 24), CI używa 22 z `.nvmrc`; skrypt to wypisuje. Różnice wersji w praktyce dotyczą tylko ostrzeżeń `EBADENGINE`.
- Domyślnie testy i lint tylko dla zmian; pełny odpowiednik CI to `--full --coverage`.
- `postgres` i `encode-smoke` wymagają Dockera i ffmpeg; bez nich SKIP (na maszynie właściciela 2026-10-04 nie ma żadnego z nich). `--strict` zamienia to w FAIL.
- Dodatkowo względem CI: `ci-parity`, `migrations` i `typecheck-all`.
- Nie jest odwzorowany workflow `images.yml` (obrazy GHCR, uśpione); obrazy buduje proces wydań (`deploy/release/`).

## Czas i co spowalnia testy (2026-10-04, Windows 10, 4 rdzenie, maszyna obciążona innymi agentami)

Przebieg `--full` na gałęzi wprowadzającej skrypt: **27 min 45 s** ściany.

| Bramka | Czas |
|---|---|
| unit (cały zestaw: 343 pliki, 2289 testów, 3 wątki) | 12 min 49 s |
| build / admin build | 8 min 18 s / 5 min 0 s |
| lint całego repo (pierwszy raz, bez cache) | 7 min 15 s |
| typecheck / typecheck-all | 2 min 54 s / 1 min 21 s (przyrostowo) |
| prisma | 1 min 38 s |
| architecture, audit, hotspots, strict-escapes, env | 6-27 s każda |

Typowy przebieg domyślny (zmiana kilku plików źródłowych, bez buildu) to kilka minut: `vitest related` + testy czytające źródła, lint zmienionych plików, oba typechecki.

Vitest (cały zestaw, 754 s ściany): same testy to 244 s, a sumarycznie import modułów 1159 s, środowisko jsdom 290 s i transformacja 106 s. Ponad 80% czasu to ładowanie modułów i jsdom osobno w każdym pliku (izolacja plików), nie wykonywanie testów; na Windows dochodzi wolny system plików i skanowanie antywirusem `node_modules`. Najwolniejsze pliki: `api/admin/videos/cover-upload/route.test.ts` 29 s, `modules/comments/patron-grant-write-access.test.ts` 15 s, `auth/auth-instance.test.ts` 14 s (pierwszy import Better Auth w treści testu: od 14 s do 135 s zależnie od obciążenia maszyny, dlatego limity czasu w `vitest.config.ts` to 300 s), `modules/users/user-deletion-guardrail.test.ts` 11 s (czyta całe `app/` i `lib/`).

Propozycje przyspieszenia bez zmiany treści testów (do zrobienia osobno, każdą zmierzyć przed i po):

1. Wykluczenie katalogu repo z Windows Defender (właściciel, Ustawienia → Ochrona przed wirusami → Wykluczenia): zwykle największy zysk przy imporcie tysięcy plików z `node_modules`.
2. `test.projects` w `vitest.config.ts`: osobny projekt `node` (ok. 290 plików) z `pool: 'threads'` (tańszy start wątku niż procesu na Windows) i projekt `dom` dla plików z `@vitest-environment jsdom`; wspólne `include`, bez zmian w testach.
3. `test.deps.optimizer.ssr` (wstępne zbundlowanie `better-auth`, `stripe`, `@aws-sdk/*`, `@prisma/client`): import tych bibliotek raz zamiast w każdym pliku.
4. Podział przebiegu na części (`vitest run --shard=1/2` i `--shard=2/2`) tylko na maszynie z większą liczbą rdzeni; na 4 rdzeniach nie pomaga.
5. Długofalowo (audyt testów, TEST-16): statyczne importy zamiast `await import()` w treści testów; to już zmiana testów.

## Kłopoty

- `typecheck` zgłasza błędy tylko w `.next/`: stary build innej gałęzi; usuń `.next`.
- Po zmianie opcji w `tsconfig.json` tsc w trybie przyrostowym potrafi oddać stare błędy: usuń `tsconfig.tsbuildinfo`.
- `Brak node_modules`: `npm ci`. Skrypt nie instaluje zależności sam (poza worktree w `mergedeploy.sh`).
- Przerwanie (Ctrl+C) zatrzymuje bramki i usuwa kontener Postgresa.
