# npm overrides (package.json)

Notatka o nietypowych `overrides`. Usunac wpis, gdy rodzic ma juz poprawke.

## undici
- `"undici": "^6.29.2"` (globalnie): shadcn / @dotenvx ciagna undici 6; 6.29.0 mial advisories HIGH (GHSA-4qv8-2p9j-2685 i inne), poprawka w 6.29.1+.
- `"jsdom": { "undici": "^8.14.1" }`: jsdom 31 wymaga undici ^8 (`interceptors.decompress`); globalny override na 6.x lamal start srodowiska jsdom w vitest. Zagniezdzony wpis ma pierwszenstwo tylko dla jsdom. Tylko devDependency (testy).

## Dlaczego `npm audit --omit=dev` widzi vitest/jsdom
better-auth ma vitest jako opcjonalny peer, wiec lancuch vitest -> jsdom -> parse5 jest raportowany mimo `--omit=dev`. Aktualizacja jsdom (parse5 8.1.1) i vitest (@vitest/mocker 4.1.12) zamyka te advisories.

## Znane, nierozwiazane (moderate, bramka je pomija)
- postcss-selector-parser <=6.1.5 przez @tailwindcss/typography (0.5.x przypina 6.0.10); brak poprawki bez major.
