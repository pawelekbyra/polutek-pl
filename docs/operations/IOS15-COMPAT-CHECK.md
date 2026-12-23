# Kontrola zgodności z iOS 15 (`npm run ops:ios15-check`)

Playwright WebKit na Windowsie nie odtwarza iPhone'a 7 (iOS 15.8, Safari 15.x), a takie telefony wywalały stronę na składni i funkcjach nowszych niż Safari 15.4 (lookbehind w regexach, bloki `static {}`, `color-mix()`, jednostki `cqi`). Ta kontrola działa **statycznie na zbudowanym wyniku**, nie na źródłach. Cel to najniższy `safari`/`ios_saf` z `browserslist` w `package.json` (dziś 15.4).

## Użycie

```bash
NODE_OPTIONS=--max-old-space-size=6144 npx next build   # env jak w .github/workflows/ci.yml (fikcyjne wartości)
npm run ops:ios15-check                                 # skanuje .next/static (js, css) i .next/server/app/**/*.html
node scripts/ops/ios15-compat-check.mjs <katalog>...    # dowolny katalog (np. pobrany bundle produkcyjny)
```

Opcje: `--target=15.0` (inny cel), `--verbose` (każde trafienie), `--json`, `--no-html`, `--warn-as-fail`, `--allowlist=<plik>`. Brak `.next/static` kończy się kodem 2 z instrukcją budowy. Kod 1 = co najmniej jeden **FAIL**.
Na Windows z `node_modules` podpiętym junctionem Turbopack nie znajduje `next`; build robi się wtedy w drzewie z własnym `node_modules` (albo z lokalnym, niezatwierdzanym `turbopack.root`).

## Co jest sprawdzane

- **JS** (parser `acorn`, pełne AST): lookbehind `(?<=`/`(?<!` w regexach i w `new RegExp("...")`, flaga `v`, modyfikatory `(?i:)`, `static {}`, atrybuty importu (`with {}`), API nowsze niż cel (`toSorted`, `Promise.withResolvers`, `Object.groupBy`, `AbortSignal.any`, `URL.canParse`, `requestIdleCallback`...), klucz `inert`, zdarzenie `scrollend`, CSS wpisany w stringi JS. Użycie API z kontrolą (`typeof`, `"x" in`, `?.`) w tym samym pliku jest WARN, bez kontroli FAIL. Next dokłada polyfille tylko przeglądarkom bez `<script type=module>`, więc Safari 15 nie dostaje żadnych.
- **CSS** (własny skaner bloków na skompilowanym CSS, także `<style>` i `style=""` w HTML): `color-mix()`, jednostki `cqi/cqw/...`, `@container` i `container-type`, interpolacja gradientu `in oklab`, `light-dark()`, `subgrid`, zagnieżdżanie CSS, zakresy w `@media (width >= ...)`, `@property`, `text-wrap`, `field-sizing`, `overflow: clip`, selektory `:popover-open`/`:user-valid`..., oraz `backdrop-filter`/`user-select`/`hyphens` bez przedrostka `-webkit-`. `:has()`, `@layer`, `dvh/svh/lvh`, `lab()/oklch()` są od 15.4 i nie są zgłaszane.
- Tabele wersji są w nagłówku skryptu (jedna reguła = `min`, pierwsza wersja Safari z funkcją). Reguła jest zgłaszana tylko, gdy `min` > cel.

## Klasy wyników

- **FAIL**: funkcja nowsza niż cel, a skaner nie widzi dla niej rozwiązania zastępczego.
- **WARN**: użyta, ale chroniona (`@supports`, `@container`, wcześniejsza deklaracja tej samej właściwości lub jej skrótu w tym samym bloku, globalne `@supports not (...)` dla tej funkcji w buildzie, kontrola `typeof`/`in`) albo tylko pogarsza wygląd (`degrades`). Dla globalnego `@supports not` skaner nie sprawdza, czy pokrywa akurat ten selektor.

Poprawność samych tintów (`--cm-*`, opacity Tailwinda) pilnują testy `css-color-mix-fallbacks`, `cm-static-fallbacks` i `tailwind-opacity-fallbacks`; ta kontrola ich nie powtarza.

## Allowlista

`scripts/ops/ios15-compat-allowlist.json`: wpisy `{ rule, file?, match?, reason }`. `reason` jest obowiązkowe (skrypt odrzuca wpis bez uzasadnienia), a nieużyte wpisy są wypisywane, żeby przeterminowane znikały.

## CI

Kontrola nie jest w `ci.yml` ani w `local-ci`: wymaga pełnego `next build` (kilka minut), więc dodałaby do CI znacznie więcej niż minutę. Uruchamiana ręcznie po zmianach CSS/zależności frontendowych i przed wydaniem, gdy ruszano style.
