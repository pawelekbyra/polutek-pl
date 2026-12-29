# Proces wydań: budowa na tymczasowej maszynie Hetzner

**Standardowa droga wydań** (od 2026-11-30). Obrazy buduje maszyna wynajęta na godzinę, serwer tylko je ładuje i uruchamia;
każde wydanie ma manifest z sumami, wiersz w ledgerze z kotwicą w R2 i wymaga raportu lokalnego CI. Stary
`/opt/serwerek/apps/polutek/deploy.sh` zostaje na zawsze jako **tryb awaryjny** ([`SERWEREK.md`](SERWEREK.md) §7).
Skrót od A do Z: [`START.md`](START.md). Historia wdrożenia procesu (instalacja K06-P7, etapy, próby T1–T14):
[`archiwum/RELEASE-PROCESS-historia.md`](archiwum/RELEASE-PROCESS-historia.md).

## Stan narzędzi na serwerze (stan faktyczny)

Sprawdzone 2026-12-02 na serwerze (tylko odczyty). Przed poleganiem na tym bloku sprawdź sam poleceniami z prawej kolumny.

| Co | Stan | Jak sprawdzić |
|---|---|---|
| Narzędzia K06-P5..P7 (`ledger.mjs`, `release-ledger.sh`, `release-install.sh`, kotwica, obowiązkowy raport CI) | **zainstalowane** w `/opt/serwerek/releases/tools/deploy/release/` (z commita `95941e5d`, #2162); stara kopia `release.bak-<czas>` obok | `cat /opt/serwerek/releases/tools/SOURCE-COMMIT; ls /opt/serwerek/releases/tools/deploy/release` |
| Ledger | działa: 7 wpisów, łańcuch zgodny, `chattr +a` ustawiony | `T=/opt/serwerek/releases/tools/deploy/release; $T/release-ledger.sh status` (dobrze: `"ok":true`), `lsattr /opt/serwerek/releases/ledger.jsonl` (litera `a`) |
| Kotwica w R2 | zgodna z lokalnym końcem łańcucha | `$T/release-ledger.sh anchor-check` (dobrze: `anchor: local head = R2 anchor`) |
| Raport lokalnego CI | **wymagany** do pełnej budowy; raporty w `/opt/serwerek/releases/ci-reports/<drzewo>.json`; wyjątek awaryjny tylko `RB_ALLOW_NO_CI=1` + `RB_NO_CI_REASON` (zapisany w manifeście i ledgerze) | `ls -t /opt/serwerek/releases/ci-reports \| head` |
| Bieżące wydanie | `7b83dce6-b2612012238` (poprzednie: `95941e5d-b2612011654`) | `cat /opt/serwerek/releases/.current-release /opt/serwerek/releases/.previous-release` |
| Tryb awaryjny | `deploy.sh` na serwerze, używany tylko gdy proces wydań nie działa | [`SERWEREK.md`](SERWEREK.md) §7 |

Po zmianie `deploy/release/` w `main` narzędzia na serwerze aktualizuje się `release-install.sh` (rozdział „Bramka typów
na maszynie budującej”, ostatni akapit); wtedy popraw ten blok.

## Po co to jest

Stary `deploy.sh` buduje obrazy na serwerze produkcyjnym (4 vCPU, 8 GB), a budowa Next.js dusi stronę.
Nowy proces buduje obrazy na maszynie wynajętej na godzinę. Serwer tylko odbiera gotowe obrazy i je uruchamia.

```
serwer: release-build.sh <sha>
  -> Hetzner API: maszyna "polutek-rb-..." (firewall: SSH tylko z IP serwera, klucz SSH jednorazowy)
  -> wysyła: git archive <sha> + PUBLICZNE zmienne NEXT_PUBLIC_* z build.env (lista dozwolonych w skrypcie)
  -> maszyna: npm ci (bramka) + docker build: app, migrator, worker, collector, admin (te same targety co deploy.sh i deploy-admin.sh)
  -> serwer ciągnie: ssh maszyna 'cat images.tar.zst' | zstd -d | docker load   (suma SHA-256 po obu stronach)
  -> maszyna skasowana (zawsze: trap, watchdog TTL 90 min, release-gc.sh)
  -> manifest.json: commit, ID obrazów (sprawdzone: na maszynie = na serwerze), wersje, czasy, koszt,
     dowód: sha256 artefaktów i obrazów, wyniki bramek -> wiersz w ledger.jsonl (łańcuch hashy)
serwer: release-deploy.sh <manifest>
  -> dysk -> weryfikacja manifestu, obrazów i wiersza w ledgerze -> backup.sh + zrzut bazy -> migracje -> app -> health
  -> encoder, collector -> panel admina (deploy-admin.sh, bez budowy) -> .env z bieżącymi obrazami -> sprzątanie (zostają 3 wydania i ich obrazy, niżej: Sprzątanie)
```

Na maszynę budującą **nie trafia żaden sekret** aplikacji. Jedyne poświadczenie, które tam jest, to jej własny
jednorazowy klucz SSH. Token Hetzner zostaje na serwerze (`/root/.ai-secrets/secrets.env`, zmienna `HETZNER_API_TOKEN`).

## Jak wydać, krok po kroku

> Normalnie wszystko robi `scripts/ops/ship.sh <PR>` („Jedna droga wydania” niżej). Kroki ręczne są zapasem.

Wszystko na serwerze, jako root, z katalogu z repo (np. `/opt/serwerek/releases/tools`, kopia `deploy/release/`).

1. PR scalony do `main`: `LOCAL_CI=1 scripts/ops/mergedeploy.sh <PR> <gałąź> <prefiks> --no-deploy` (komputer właściciela; scala przy PASS i wysyła raport CI na serwer). **Zawsze `--no-deploy`:** bez tej flagi skrypt po scaleniu uruchamia awaryjny `deploy.sh`, który buduje obrazy na produkcji z pominięciem manifestu, ledgera i raportu CI; wdrożenie robią kroki 2-5. Zapisz SHA: `git ls-remote origin main`.
2. Budowa: `deploy/release/release-build.sh <sha>`. Wymaga raportu lokalnego CI dla drzewa tego commita (`mergedeploy.sh` z `LOCAL_CI=1` kładzie go w `/opt/serwerek/releases/ci-reports/`, albo `RB_CI_REPORT=<plik>`), zob. „Obowiązkowy raport lokalnego CI”.
   Skrypt sam przechodzi w tło: zerwane SSH niczego nie przerywa. Log: `/opt/serwerek/releases/logs/build-*.log`.
   Ostatnia linia: `DONE (full)` i ścieżka do manifestu.
3. Podgląd bez zmian: `deploy/release/release-deploy.sh /opt/serwerek/releases/<tag>/manifest.json --check`.
   Pokazuje, czy obrazy się zgadzają, czy manifest jest w ledgerze (dowód wydania, niżej) i jakie migracje czekają. W telemetrii zostaje wiersz `deploy-check` (nie `deploy`),
   więc panel administratora nie liczy podglądu jako wdrożenia.
4. Wydanie: `deploy/release/release-deploy.sh /opt/serwerek/releases/<tag>/manifest.json`.
   - Migracje wideo (np. tabela `VideoEncodeJob`): dodaj `RD_DRAIN_ENCODER=1` (encoder zatrzymany przed migracją).
   - Chcesz najpierw zobaczyć listę migracji po zrobieniu kopii: `--stop-before-migrate`, potem uruchom bez tej opcji.
5. Ostatnia linia logu: `OK: polutek-app:<tag> is live` (lub `OK (WITH WARNINGS)`).

Blokada `.deploy.lock` jest wspólna z `deploy.sh` i `deploy-admin.sh`: dwa wdrożenia naraz się nie uruchomią.
### Panel admina w tym samym procesie (K06-P6)

- **Budowa:** `release-build.sh` buduje na maszynie także `polutek-admin:<tag>` (`Dockerfile.admin`, target `admin`, bez
  build args, jak `deploy-admin.sh`). Obraz jest w manifeście (`images.admin`, wpis `image:admin` w `artifacts`) i w ledgerze.
  `RB_ADMIN=0` pomija panel (manifest bez panelu, wydanie nie rusza panelu). Bramka typów obejmuje już `apps/admin`.
- **Wydanie:** po zdrowej app, encoderze i collectorze `release-deploy.sh` uruchamia `deploy-admin.sh <tag>` z
  `DEPLOY_LOCK_HELD=1` (dziedziczy `.deploy.lock`) i `ADMIN_NO_BUILD=1` (brak obrazu = błąd, nigdy budowa na serwerze).
  `deploy-admin.sh` robi to co zawsze: start, health, przy błędzie powrót do poprzedniego obrazu panelu, pliki
  `.current-admin-image`/`.previous-admin-image`, linia `ADMIN_IMAGE` w `.env`. **Nieudany panel nie psuje wydania**: strona
  zostaje na nowym obrazie, wynik `OK (WITH WARNINGS) ... panel not updated`, panel działa na starym obrazie.
- `RD_ADMIN=auto` (domyślnie): panel jest aktualizowany tylko, gdy już działa na tym serwerze (jest `.current-admin-image`);
  `RD_ADMIN=1` uruchamia go też po raz pierwszy, `RD_ADMIN=0` nie rusza panelu. Panel już na tym obrazie: bez restartu.
- **Rollback:** `--rollback <manifest>` cofa też panel do obrazu z tego manifestu (gdy jest na dysku); `--rollback` bez
  manifestu panelu nie rusza. Sam panel: `./deploy-admin.sh x --rollback` (bez zmian).
- **Stara droga zostaje:** ręczne `./deploy-admin.sh <tag>` (buduje z `./src`) działa jak dotąd, te same pliki stanu.
- Sprzątanie wydań usuwa też `polutek-admin:<tag>` starych wydań (nigdy obrazu z `.current-admin-image`/`.previous-admin-image`).
- Wymaga na serwerze aktualnego `deploy-admin.sh` z repo (`cp src/deploy/serwerek/deploy-admin.sh /opt/serwerek/apps/polutek/`);
  stara kopia też zadziała (obraz jest już załadowany, więc nie buduje), ale nie zna `ADMIN_NO_BUILD`.

### Sprzątanie po wydaniu

Po udanym wydaniu `release-deploy.sh`:

1. Usuwa katalogi wydań starsze niż `KEEP_RELEASES` (domyślnie 3) najnowszych. Bieżące i poprzednie wydanie zostają zawsze.
2. Usuwa obrazy `polutek-app`, `polutek-migrator`, `polutek-worker`, `polutek-collector` i `polutek-admin`, których
   nic nie potrzebuje, także pozostałości po nieudanych budowach, starym `deploy.sh` i wcześniej usuniętych wydaniach.

Obraz zostaje, gdy wskazuje go: manifest któregokolwiek zachowanego wydania (także `.current-release` i
`.previous-release`), `services.env` obok manifestu, plik stanu `.current-*-image` / `.previous-*-image` albo dowolny kontener (też zatrzymany).
Zostają też tagi `current` (ręczny zapas z `docker-compose.yml`) i `test` (stos testowy). Skrypt nie dotyka innych
repozytoriów obrazów ani wolumenów i nie używa `rmi -f`. Osobno, jak dotąd, `docker image prune -f` usuwa obrazy
bez tagu (z całego serwera).

- Gdy trwa `release-build.sh` (blokada `.build.lock`), obrazy zostają do następnego wydania: budowa ładuje obrazy,
  zanim zapisze manifest.
- Gdy nie da się odczytać któregoś manifestu albo listy kontenerów, żaden obraz z tagiem nie jest usuwany, a wydanie
  kończy się `OK (WITH WARNINGS) ... image cleanup`.
- Sprzątanie działa tylko po udanym wydaniu. Gdy budowa odmawia z braku miejsca, to ona go nie zwolni.

### PR tylko z dokumentacją

PR, który zmienia wyłącznie `docs/**` i pliki `*.md` (poza `public/`, bo `public/` trafia do obrazu):

- **nie wymaga wydania:** obraz aplikacji go nie zawiera (`.dockerignore` pomija `docs/`, a obraz uruchomieniowy kopiuje tylko
  build Next.js, `public/` i kod), więc nowy obraz byłby identyczny w działaniu;
- **nie uruchamia CI GitHuba:** `ci.yml` ma filtr `paths-ignore` (`docs/**`, `**/*.md`) dla PR i dla `main` ([`CI.md`](CI.md));
- można go scalić po lokalnym `npm run quality:docs` (0 problemów):
  `SKIP_CI=1 scripts/ops/mergedeploy.sh <PR> <gałąź> docs --no-deploy`;
- po scaleniu wydanie jest potrzebne tylko wtedy, gdy od ostatniego wydania zmienił się kod albo obraz (wtedy zwykła ścieżka:
  lokalne CI na `main`, `release-build.sh`, `release-deploy.sh`). Kopię dokumentacji na serwerze (`/opt/serwerek/docs`)
  odświeża tylko `deploy.sh`, więc może być o krok za repo; źródłem prawdy jest repo.

## Bramka typów na maszynie budującej

Przed budową obrazów skrypt uruchamia na maszynie `RB_GATE` w czystym kontenerze Node 22: `npm ci`, `prisma generate`
i `tsc -p tsconfig.typecheck.json --noEmit` (kod strony, `lib`, `scripts`, `services` i panel; bez `tests/`). Błąd
któregokolwiek kroku kończy budowę przed `docker build`: nie powstaje żaden obraz ani manifest (`gate failed: no images
built, no manifest written`), maszyna jest usuwana jak zawsze. `gate.json` w manifeście zapisuje komendę, kod wyjścia,
czas, wersje (node, npm, typescript), znacznik `typecheck` i sumę sha256 pełnego logu bramki. Własny `RB_GATE` bez `tsc`
daje w logu ostrzeżenie `WARN: RB_GATE has no TypeScript check`. Typy sprawdza dodatkowo `next build` w obrazie (K06-P1).
Koszt: ok. 3 min dłuższa budowa (maszyna i tak jest liczona za całą godzinę).
Typy testów (`tsconfig.json`) nie są w bramce maszyny; pilnuje ich bramka `typecheck-all` lokalnego CI (zielona od 2026-12-01, #2160), a jej PASS jest wymagany w raporcie CI.
Po zmianie zainstaluj narzędzia: `deploy/release/release-install.sh` z aktualnej kopii repo (kopiuje `deploy/release/` do `/opt/serwerek/releases/tools/deploy/release/`, stara kopia zostaje jako `release.bak-<czas>`, ledger dostaje `chattr +a`; od K06-P5 dochodzi `deploy/release/lib/ledger.mjs`, od K06-P7 `release-ledger.sh` i `release-install.sh`).

## Dowód wydania: manifest i ledger (K06-P5)

**Manifest** (`schema: polutek-release-manifest/2`) poza dotychczasowymi polami ma dwa bloki dowodu:

- `artifacts`: lista wszystkiego, co wydanie zawiera, z sumą SHA-256: `source.tar` (`git archive` commita, też `tree`
  w `source`), `images.tar.zst` (strumień obrazów; ta sama suma po stronie maszyny i serwera), `build-args.public`,
  `gate.log` i `image:<rodzaj>` (ID obrazu = sha256 jego konfiguracji). `revision` to commit, `created` to czas.
- `gates`: `builder` (wynik bramki z `gate.json`: `ok`, kod wyjścia, `typecheck`, sha256 logu) i `local_ci`
  (zob. niżej: od K06-P7 obowiązkowe).
- `override` (K06-P7): `null` albo wyjątek awaryjny „wydanie bez lokalnego CI” (`kind`, `reason`, `at`, `by`, `report_error`).

### Obowiązkowy raport lokalnego CI (K06-P7)

> Od 2026-12-26 raport daje zielone CI z GitHuba („Jedna droga wydania” niżej). Reguły poniżej dotyczą zapasowego raportu lokalnego.

Pełna budowa (`release-build.sh <sha>`, nie `--probe`) **odmawia startu bez ważnego raportu lokalnego CI**. Sprawdzenie
jest przed utworzeniem maszyny i przed jakimkolwiek wywołaniem API Hetzner (nic nie kosztuje). Raport:

- `RB_CI_REPORT=<plik>`, a gdy go nie podano: `/opt/serwerek/releases/ci-reports/<drzewo git>.json` (tam kładzie go
  `scripts/ops/mergedeploy.sh` po scaleniu z `LOCAL_CI=1`, zob. `LOCAL-CI.md`; katalog: `RB_CI_DIR`).
- Ważny, gdy: `ok: true`; czysty worktree; to samo drzewo git (`tree`) co wydawany commit (squash merge = nowy commit, to
  samo drzewo); przebieg nie był zawężony (`--only`, `--skip`); żadna bramka nie ma `FAIL` ani `SKIP` po nieudanej
  zależności; **każda bramka wydania ma `PASS`**: `prisma`, `ci-parity`, `migrations`, `unit`, `typecheck`, `typecheck-all`,
  `lint`, `architecture`, `hotspots`, `strict-escapes`, `env` (`RELEASE_CI_GATES` w `deploy/release/lib/manifest.mjs`). Pozostałe
  (`audit`, `postgres`, `encode-smoke`, `build`, `admin-build`) mogą mieć `SKIP` tylko z braku narzędzia/sieci albo trybu;
  takie SKIP są wypisane w `gates.local_ci.skipped`. `RB_CI_STRICT=1`: wszystkie bramki muszą mieć `PASS`.
- Wynik trafia do `gates.local_ci` manifestu (z sha256 raportu), a `local_ci_ok` do wiersza ledgera.

**Wyjątek awaryjny:** `RB_ALLOW_NO_CI=1 RB_NO_CI_REASON="<powód, min. 10 znaków>" deploy/release/release-build.sh <sha>`.
Budowa idzie dalej bez raportu (albo mimo nieważnego), a manifest dostaje `override` z powodem, czasem, użytkownikiem
(`SUDO_USER`/`USER`) i błędem raportu. Wiersz `build` w ledgerze zapisuje `override` (powód, czas, kto), więc wyjątku nie
da się ukryć bez zerwania łańcucha. `release-deploy.sh <manifest> --check` (i wydanie) pokazuje
`WARN: OVERRIDE: built WITHOUT a valid local CI report (by ... at ...: <powód>)` i kończy z ostrzeżeniem
`built without local CI`. Bez powodu: odmowa. Rollback nie patrzy na CI.

Manifesty `/2` zbudowane przed K06-P7 bez `local_ci` dalej się weryfikują, wydają i cofają (reguła działa przy budowie).

`validateManifest` dla `/2` sprawdza, że każdy obraz ma swój wpis w `artifacts` z tą samą sumą, że są `source.tar` i
`images.tar.zst` i że bramka przeszła. Manifesty `/1` (zbudowane wcześniej) dalej przechodzą weryfikację i rollback.

**Ledger** `/opt/serwerek/releases/ledger.jsonl` (`RB_LEDGER`, kod `deploy/release/lib/ledger.mjs`): jeden wiersz JSON na
zdarzenie, tylko dopisywany (`O_APPEND`, blokada `ledger.jsonl.lock` wspólna dla budowy i wydania). Wiersz ma `seq`,
`ts`, `type` (`build`, `adopt`, `deploy`, `rollback`), sha256 manifestu, tag, commit, ID obrazów, `prev` (hash
poprzedniego wiersza; pierwszy: 64 zera) i `hash` (sha256 kanonicznego JSON wiersza bez `hash`). Zmiana, usunięcie
lub przestawienie dowolnego wiersza psuje łańcuch od tego miejsca.

- `release-build.sh` po zapisaniu manifestu dopisuje wiersz `build`. Gdy się nie uda, budowa kończy się błędem.
- `release-deploy.sh <manifest> --check` (i każde wydanie) przed czymkolwiek innym sprawdza cały łańcuch i to, że ten
  manifest ma wiersz `build`/`adopt` z tą samą sumą, tagiem, commitem i obrazami. Manifest poprawiony po budowie (nawet
  z nowym `.sha256`) albo nieobecny w ledgerze: `release proof does not verify ...; nothing changed`.
- Udane wydanie dopisuje `deploy`, rollback `rollback`. To jest best effort: problem z ledgerem przy rollbacku daje
  tylko ostrzeżenie (**rollback zawsze dozwolony**, bez dowodu).
- Ręcznie: `node deploy/release/lib/ledger.mjs verify --ledger /opt/serwerek/releases/ledger.jsonl [--manifest <plik>]`.

**Manifesty sprzed ledgera** nie mają wiersza, więc `release-deploy.sh` ich nie wyda (rollback do nich działa). Żeby je
wydać, człowiek dopisuje świadomie wiersz `adopt` (widać w ledgerze, że to nie zapis z budowy):
`deploy/release/release-ledger.sh adopt <manifest> "<notatka>"` (blokada, kontrola `.sha256`, bez duplikatów, kotwica w R2).
Jednorazowe kroki instalacji z 2026-12-01 (adopt trzech starszych manifestów): [`archiwum/RELEASE-PROCESS-historia.md`](archiwum/RELEASE-PROCESS-historia.md).

**Zepsuty łańcuch** (np. ręczna edycja): wydania stoją, rollback działa. Nie poprawiać wierszy. Rotacja (świadoma,
człowiek):

```bash
cd /opt/serwerek/releases
node tools/deploy/release/lib/ledger.mjs head --ledger ledger.jsonl || true   # zanotuj, co się da
chattr -a ledger.jsonl                                   # zdjęcie append-only (inaczej mv się nie uda)
mv ledger.jsonl ledger.jsonl.broken-$(date -u +%Y%m%d)
echo $(( $(cat ledger.jsonl.epoch 2>/dev/null || echo 1) + 1 )) > ledger.jsonl.epoch   # nowa epoka kotwic
: > ledger.jsonl && chattr +a ledger.jsonl
tools/deploy/release/release-ledger.sh adopt <manifest> "po rotacji <data>"   # dla każdego manifestu do wydania
```

Kotwice starej epoki zostają w R2 (blokada 14 dni) i już nie obowiązują; `--check` pisze o nich przy braku kotwicy
nowej epoki. Powrót do starego pliku przy nowszej epoce w R2 daje `MISMATCH`.

### Jedna droga wydania: `ship.sh` i testy na GitHubie (decyzja właściciela 2026-12-26)

```bash
scripts/ops/ship.sh <numer PR>          # od otwartego PR-a do produkcji
```

**Cel: do 10 minut od „wrzucaj”** przy zmianie samej strony. Dłużej = od razu powiedz właścicielowi dlaczego. Testy idą **raz, na
GitHubie, na PR-ze** (zwykle kończą się, gdy właściciel ogląda podgląd). Lokalnego CI nie uruchamia się do wydania (serwer
nadal przyjmie taki raport, np. przy awarii GitHuba).

Skrypt po kolei: dociąga gałąź do `main`, sprawdza **przed scaleniem**, czego wymaga różnica względem produkcji, czeka na zielone CI,
scala, sprawdza, że `main` ma dokładnie przetestowane drzewo (jak nie: czeka na CI na `main`), wysyła raport, buduje, wdraża (z kopią
i zrzutem bazy) i sprawdza health. Zmiana samych testów, dokumentacji i narzędzi jest tylko scalana (`--redeploy` wymusza wydanie).

| Co zmienione | Co trzeba |
|---|---|
| wygląd, teksty, strony, testy, dokumentacja, narzędzia, skrypty w `package.json` | nic |
| płatności, logowanie, dostęp, baza, wideo, infrastruktura (`isSensitive()`) | świadomy przegląd i `--sensitive-reviewed`; migracja niszcząca: osobna zgoda (CLAUDE.md §4.0) |
| `package-lock.json` | zgoda właściciela i `--owner-approved-deps` |

**Budowa tylko tego, co się zmieniło:** gdy różnica (poza testami, dokumentacją i narzędziami) mieści się w `app/` i `public/`, powstaje
tylko obraz strony (`mode: "web"`); migracje, encoder, kolektor i panel zostają nietknięte, także przy rollbacku. Inaczej pełna
budowa. `RB_WEB_ONLY=0` wymusza pełną.

Raport (`source: "github-actions"`) robi `scripts/ops/ci-report-from-github.mjs`. Reguły są w jednym miejscu,
`deploy/release/lib/ci-github.mjs`, a serwer sprawdza je drugi raz (`manifest.mjs ci-gate`):

| Reguła | Odmowa, gdy |
|---|---|
| Bieg | nie jest zielonym biegiem `CI` dla wydawanej treści: push na `main` dla tego commita albo bieg PR-a, którego czubek ma **identyczne drzewo git** (serwer liczy je sam z `refs/pull/*`) |
| Joby | któryś z `static`, `unit`, `postgres`, `actionlint` nie jest `success`. `heavy` i `audit` nie są wymagane |
| Baza | commit działający na produkcji nie jest przodkiem wydawanego |
| Zmiany | brak flagi z tabeli wyżej; flagi zapisują się w raporcie i manifeście |

Serwer **nie ufa raportowi**: sam liczy `git diff baza..wydanie` w swoim repo i porównuje z listą w raporcie, sprawdza drzewo,
commit, bieg i joby jeszcze raz, a obcy `source` odrzuca. `release-deploy.sh` odmawia, jeśli baza z raportu nie jest tym,
co działa na produkcji w chwili wdrożenia (zakres zmian był sprawdzony względem bazy).
Ślad w ledgerze: pola `ci_source`, `ci_run` (adres biegu), `ci_base`. `--check` pokazuje „local CI ok=true (4 gates) via github-actions <adres>”.

Granica zaufania jest taka sama jak przy lokalnym CI: raport przychodzi z komputera wydającego (tam działa `gh`). Serwer nie ma
tokenu GitHuba, więc nie sprawdza biegu u źródła; sprawdza wszystko, co da się policzyć z samego repo.

Instalacja zmian narzędzi na serwerze: `release-install.sh` (zob. wyżej), po scaleniu PR-a. Nie edytuje się plików ręcznie.

### Kotwica ledgera poza serwerem i chattr +a (K06-P7)

Sam łańcuch wykrywa edycję, ale root mógłby przepisać cały plik z nowymi hashami. Dlatego:

- **Kotwica w R2.** Po każdym dopisanym wierszu (`build`, `deploy`, `rollback`, `adopt` przez `release-ledger.sh`) skrypt
  zapisuje koniec łańcucha jako osobny obiekt `serwerek-backups/ledger-anchor/e<epoka>-<seq>-<hash>.json` (treść: epoka,
  numer wpisu, hash, czas, host). Bucket ma blokadę obiektów 14 dni (serwer nie nadpisze ani nie skasuje kotwicy) i regułę
  cyklu życia 30 dni; dlatego każda kotwica ma własną nazwę. Uwierzytelnienie: to samo co `backup.sh`
  (`/etc/serwerek/backup.env`: `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, rclone skonfigurowany zmiennymi
  środowiska), bez nowych sekretów; klucze nie trafiają do logu ani na linię poleceń. R2 niedostępny przy zapisie:
  ostrzeżenie (`ledger anchor`), budowa/wydanie/rollback idą dalej; później `release-ledger.sh anchor`.
- **Porównanie.** `release-deploy.sh <manifest> --check` i każde wydanie porównują lokalny ledger z najnowszą kotwicą tej
  epoki: zgodny koniec = `anchor: local head = R2 anchor`; lokalnie nowsze wpisy bez kotwicy, brak kotwicy (np. ponad
  30 dni bez wpisu) albo R2 niedostępny = **ostrzeżenie**, wydanie idzie dalej; wpis wskazany przez kotwicę ma inny hash,
  lokalny plik jest krótszy niż kotwica albo R2 ma kotwice nowszej epoki = `anchor: MISMATCH ...; nothing changed`
  (wydanie stoi). **Rollback nigdy tego nie sprawdza.** Ręcznie: `release-ledger.sh anchor-check` (kod 1 tylko przy
  MISMATCH), `release-ledger.sh status`. `RB_ANCHOR=0` wyłącza kotwicę (np. inny host), `RB_ANCHOR_REMOTE`,
  `RB_ANCHOR_ENV`, `RB_ANCHOR_TIMEOUT=30`.
- **`chattr +a ledger.jsonl`** (`release-install.sh` ustawia to sam): plik tylko do dopisywania także dla roota, dopóki
  ktoś świadomie nie zrobi `chattr -a`. Dopisywanie (`O_APPEND`) działa bez zmian. Zdjęcie: tylko przy rotacji (wyżej).
  Sprawdzenie: `lsattr /opt/serwerek/releases/ledger.jsonl` (litera `a`).

Ograniczenie: root nadal może zdjąć `+a` i przepisać plik, ale wtedy kotwice w R2 (których serwer nie skasuje przez
14 dni) pokażą niezgodność przy najbliższym `--check`. Po 30 dniach bez żadnego wpisu kotwica znika (cykl życia):
`release-ledger.sh anchor` zapisuje ją ponownie.

## Co kosztuje

Ceny z API Hetzner (24.11.2026, brutto, lokalizacja nbg1, tam gdzie serwer):

| Typ | vCPU / RAM | €/h (z IPv4) | Uwagi |
|---|---|---|---|
| cpx32 | 4 / 8 GB | 0,071 | domyślny wybór skryptu (najtańszy dostępny ≥ 4 vCPU / 8 GB) |
| cpx42 | 8 / 16 GB | 0,138 | szybsza budowa: `RB_SERVER_TYPE=cpx42` |
| cx33, cpx31 | 4 / 8 GB | 0,017–0,034 | tańsze, ale dziś **niedostępne** w nbg1, fsn1, hel1 |

Skrypt wybiera typ sam (najtańszy dostępny w tej lokalizacji, x86, bo serwer jest x86).
Hetzner liczy za każdą rozpoczętą godzinę, więc jedno wydanie (budowa < 60 min) kosztuje ok. **0,07 €**.
Przy 25 wydaniach miesięcznie wychodzi ok. **1,8 €/mies.** Ruch między maszyną a serwerem mieści się w limicie.
Każde uruchomienie zapisuje koszt w logu i w `/opt/serwerek/releases/costs.log`.

## Jak cofnąć

- **Kto może cofnąć:** agent cofa **własne** wydanie sam, bez pytania właściciela, gdy weryfikacja po wydaniu (health, logi, smoke z „Jak sprawdzić po wydaniu”) się nie powiodła; potem wpis `ai-log` i krótka informacja dla właściciela. Cofnięcie cudzego wydania albo przywrócenie bazy ze zrzutu to już decyzja właściciela (spójnie z `CLAUDE.md` §0).
- **Kod, od razu:** `deploy/release/release-deploy.sh --rollback`. Wraca do poprzedniego wydania z
  `/opt/serwerek/releases/.previous-release`, a gdy go nie ma, do `.previous-image`. Rollback **jest zawsze dozwolony**:
  wystarczą obrazy na dysku, nie trzeba żadnego dowodu. Można też wskazać konkretny manifest:
  `--rollback /opt/serwerek/releases/<tag>/manifest.json` (ścieżka może być względna, liczona od bieżącego katalogu).
- **Wskaźniki wydań** (`/opt/serwerek/releases/.current-release` i `.previous-release`, manifesty bieżącego i poprzedniego
  wydania) przestawia także rollback: `.current-release` wskazuje manifest, na którym app działa po rollbacku (podany albo
  znaleziony po obrazie app w manifestach), a `.previous-release` wydanie, z którego wracasz. Dzięki temu drugi
  `--rollback` bez argumentu wraca tam, skąd przyszedł. Gdy obraz po rollbacku nie ma manifestu (zbudował go stary
  `deploy.sh`), `.current-release` jest usuwany (nie wskazuje wydania, które już nie działa), a `.previous-release` to
  wydanie, które właśnie zeszło. Nieudany rollback wskaźników nie rusza.
- **Rollback nigdy nie zostawia strony na zepsutym obrazie.** Gdy obraz, do którego wracasz, nie przejdzie health,
  skrypt od razu uruchamia ostatni zdrowy obraz z plików stanu (to, co działało przed komendą, potem `.current-image`,
  `.previous-image`), znowu sprawdza health i kończy kodem 1 z opisem (`app is back on ... (healthy)`); pliki stanu się
  nie zmieniają. Tak samo przy wydaniu, gdy nowa app nie wstanie. Komunikat `SITE DOWN` znaczy, że żaden obraz nie wstał:
  wtedy tryb awaryjny `./deploy.sh <tag>`.
- Stara droga działa dalej: `cd /opt/serwerek/apps/polutek && ./deploy.sh <tag> --rollback`
  (te same pliki stanu `.current-image` i `.previous-image`).
- **Schemat bazy nie jest cofany automatycznie.** Po migracji niszczącej przywróć zrzut sprzed wdrożenia
  (`/opt/serwerek/backups/pre-deploy-<tag>-*.sql.gz`). O tym decyduje człowiek, bo traci się dane z okna wdrożenia.
- **`.env` (linie `APP_IMAGE=...`, `MIGRATOR_IMAGE`, `ENCODER_IMAGE`, `COLLECTOR_IMAGE`, `ADMIN_IMAGE`)**: `release-deploy.sh` zapisuje je
  sam na końcu każdego wydania i rollbacku (także nieudanego) oraz przy `--sync-env`, z plików `.current-*`
  (`ADMIN_IMAGE` z `.current-admin-image`; bez tego pliku linii nie ma). `deploy-admin.sh` po udanym wdrożeniu i rollbacku
  panelu przepisuje w `.env` samą linię `ADMIN_IMAGE`; `deploy.sh` zapisuje wszystkie pięć. **Po każdym wdrożeniu lub rollbacku
  starym `deploy.sh` uruchom `deploy/release/release-deploy.sh --sync-env`.** (`deploy.sh` z repo od commita „deploy.sh: .env w zgodzie” robi to sam po udanym wdrożeniu i rollbacku; komenda przyda się po wersji na serwerze sprzed tej zmiany.) Inaczej ręczne `docker compose up -d`
  mogłoby wrócić do starszego obrazu (lub do nieistniejącego `:current`).

## Co zrobić przy awarii

| Sytuacja | Co robić |
|---|---|
| Hetzner API nie działa / brak typu maszyny | Spróbuj innej lokalizacji (`RB_LOCATION=fsn1`) lub typu (`RB_SERVER_TYPE=ccx23`). Pilna poprawka: **stary `deploy.sh`** (buduje na serwerze, najlepiej wieczorem). |
| Budowa się wywala | Log w `releases/logs/build-*.log`. Maszyna jest skasowana automatycznie. Produkcja nietknięta. |
| Skrypt padł, maszyna mogła zostać | `deploy/release/release-gc.sh --list`, potem `release-gc.sh --all`. Usuwa tylko zasoby z etykietą `managed-by=polutek-release` i nazwą `polutek-rb-*`, nigdy serwera produkcyjnego. Watchdog i tak kasuje maszynę po 90 min, a timer `polutek-release-gc.timer` (co 30 min) wygasłe. `release-gc.sh` (i start kolejnej budowy) usuwa też lokalne katalogi `/run/release-build.*` po budowie zabitej `kill -9` (jednorazowy klucz SSH); `--list` je pokazuje. |
| Suma kontrolna przesyłu się nie zgadza | Manifest nie powstaje, więc `release-deploy.sh` nie wyda takich obrazów. Puść budowę jeszcze raz. |
| Migracja nie przeszła | App nie jest restartowana, strona działa na starym obrazie. Zrzut sprzed wdrożenia jest w logu. |
| Nowa app nie przechodzi health | Automatyczny rollback do ostatniego zdrowego obrazu i ponowny health (schemat zostaje zmigrowany). |
| Mało miejsca na dysku | Budowa wymaga ≥ 8 GB wolnego, wydanie ≥ 5 GB. Posprzątaj: `docker image prune`, `docker builder prune`. |

## Jak sprawdzić po wydaniu

1. `docker ps`: app, encoder i collector mają nowy tag.
2. `curl -s -o /dev/null -w "%{http_code}" https://www.pawelperfect.com/api/health` daje `200`
   (skrypt sprawdza to sam, a także readiness z tokenem, redis i srh).
3. Na stronie widać zmianę. Telemetria: wiersz `deploy` w `telemetry.job_run` (opis `release: <tag>`; rollback to też `deploy`, sam `--check` to `deploy-check`).
4. `release-gc.sh --list` pokazuje puste listy: żadna maszyna nie została.

## Ustawienia (zmienne środowiska)

Budowa: `RB_SERVER_TYPE`, `RB_LOCATION`, `RB_MIN_CORES=4`, `RB_MIN_MEM_GB=8`, `RB_TTL_MIN=90`,
`RB_GATE` (domyślnie `npm ci --no-audit --no-fund && npx prisma generate && npx tsc -p tsconfig.typecheck.json --noEmit`, definicja w `deploy/release/lib/gate.mjs`), `RB_MIN_FREE_GB=8`,
`RB_REPO` (repo z commitem, domyślnie lustro `/opt/serwerek/releases/repo.git`), `RB_DOCKER_MATCH=1` (na maszynie
ta sama wersja Dockera co na serwerze), `RB_EXTRA_SSH_CIDRS`, `RB_LOAD_RATE` (limit przesyłu, wymaga `pv`).
Próby (T3): `RB_NO_LOAD=1` buduje i kompresuje obrazy na maszynie, ale **nic nie przesyła na serwer** (bez `docker load`,
bez manifestu; podsumowanie w `$RB_HOME/<tag>/no-load.json`). `RB_VM_CHECK=<plik>` uruchamia ten skrypt bash na maszynie
po zbudowaniu obrazów (zmienne `TAG`, `SHA`; wynik w `logs/vmcheck-<run>.log`; nie przerywa budowy).
`RB_ALLOW_NOT_MAIN=1` pozwala zbudować commit spoza `main` (np. gałąź PR). RAM maszyny jest próbkowany co 2 s (szczyt w logu).
Wydanie: `RD_MIN_FREE_GB=5`, `RD_BACKUP=full|dump`, `RD_DRAIN_ENCODER=1`, `HEALTH_TIMEOUT=150`, `KEEP_RELEASES=3`.
`RELEASE_FOREGROUND=1` wyłącza przejście w tło. Testy: `node --test deploy/release/test/*.test.mjs` (pomocniki + zachowanie `release-deploy.sh` z udawanym `docker`:
rollback na zepsuty obraz, `.env`, ścieżki manifestu, sprzątanie obrazów wydań, sprzątanie `/run/release-build.*`, dowód wydania i ledger, od K06-P7 kotwica w R2 z udawanym `rclone`, odmowa `release-build.sh` bez raportu CI i wyjątek `RB_ALLOW_NO_CI`, `release-ledger.sh`, `release-install.sh`; testy bash działają tylko na Linuksie, na Windows są pomijane). `RB_WORK_ROOT` (domyślnie `/run`).
Dowód: `RB_CI_REPORT` (raport lokalnego CI, **obowiązkowy** przy pełnej budowie; domyślnie `$RB_CI_DIR/<drzewo>.json`, `RB_CI_DIR=$RB_HOME/ci-reports`), `RB_CI_STRICT=1` (każda bramka PASS), wyjątek `RB_ALLOW_NO_CI=1` + `RB_NO_CI_REASON`, `RB_LEDGER` (domyślnie `$RB_HOME/ledger.jsonl`), kotwica: `RB_ANCHOR=1`, `RB_ANCHOR_REMOTE=R2:serwerek-backups/ledger-anchor`, `RB_ANCHOR_ENV=/etc/serwerek/backup.env`, `RB_ANCHOR_TIMEOUT=30`.

## Plan wdrożenia procesu (etapy z audytu)

Etapy 2–5 są za nami (kod w `main`, wydanie bazowe, pierwsze prawdziwe wydania, narzędzia K06-P7 na serwerze), `deploy.sh` jest już tylko trybem awaryjnym. Otwarte: **etap 0** (porządek dysku: `src-before-*`, cache budowania, wykluczenia w `backup.sh`) i **etap 1** (osobny projekt Hetzner z tokenem tylko do maszyn budujących; dziś token widzi też serwer produkcyjny), oba w [`STATUS.md`](STATUS.md). Pełna tabela i wyniki prób T1–T14: [`archiwum/RELEASE-PROCESS-historia.md`](archiwum/RELEASE-PROCESS-historia.md).
