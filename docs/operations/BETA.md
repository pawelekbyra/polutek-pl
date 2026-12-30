# Wersja testowa (beta) strony publicznej

Dopóki strona nie jest oficjalnie otwarta, jest oznaczona jako **wersja testowa**. Jeden przełącznik w jednym
miejscu: `lib/site-stage.ts` (`SITE_IS_BETA`), sterowany zmienną **`NEXT_PUBLIC_SITE_BETA`**.
Domyślnie (zmienna pusta lub brak) **beta jest WŁĄCZONA**.

## Co robi beta

| Element | Zachowanie |
|---|---|
| Pasek | **Usunięty 2026-10-07** na prośbę właściciela (komponent `BetaNotice` i wpisy w katalogach skasowane). Beta nie pokazuje już żadnego paska; zostają noindex, pusta mapa strony i neutralny opis. |
| noindex | `robots: { index: false, follow: false }` w metadanych (`app/layout.tsx`) oraz nagłówek `X-Robots-Tag: noindex, nofollow` na **każdej** odpowiedzi (strony, `/api`, `/_next`, obrazy, SVG, dźwięk, manifest; `next.config.mjs`), z wyjątkiem `robots.txt` i `sitemap.xml`. Decyzja właściciela 2026-10-11: nic ze strony nie ma się indeksować. |
| robots.txt | **`User-agent: *` / `Disallow: /`** i bez linii `Sitemap:` (`app/robots.ts`; twarda zasada właściciela „noindex wszędzie”, 2026-12-08). Wcześniej crawling był dozwolony, żeby robot widział `noindex`; skutek uboczny obecnej wersji: adres, do którego ktoś linkuje, może pojawić się w Google jako sam URL bez treści („zablokowany przez robots.txt”). Po starcie (`NEXT_PUBLIC_SITE_BETA=false`) wracają dawne reguły (`Allow: /`, Disallow dla `/admin/`, `/api/`, wyszukiwarki) i `Sitemap:`. |
| sitemap.xml | w becie **pusta** (nie wystawiamy adresów, o których prosimy „nie indeksuj”). |
| Tytuł i opis strony głównej | tytuł karty przeglądarki to tytuł wybranego filmu w języku strony (polski albo angielski), także w becie i po przełączeniu filmu (decyzja 2026-12-30); bez filmu „POLUTEK.COM” (`SITE_TITLE`). Opis i podglądy społecznościowe w becie zostają neutralne (`lib/site-stage-metadata.ts`). |

Strony prawne, przekierowania panelu admina (`middleware.ts`) i reszta tras są bez zmian.

## Jak wyłączyć przy starcie (launch)

1. W `build.env` na serwerku dopisz `NEXT_PUBLIC_SITE_BETA=false` (`deploy.sh` przekazuje do budowy wszystkie
   `NEXT_PUBLIC_*`; `Dockerfile` ma `ARG NEXT_PUBLIC_SITE_BETA`).
2. Przebuduj i wdróż obraz. To zmienna **czasu budowy** (wartość trafia do kodu przeglądarki i do manifestu
   nagłówków), więc zmiana na działającym kontenerze nic nie da.
3. Po wdrożeniu: brak paska, brak `X-Robots-Tag` i `noindex`, `robots.txt` znów pozwala na crawling i podaje sitemapę, `sitemap.xml`
   znów wylicza strony, tytuł i opis wracają do dawnych.
4. Wyszukiwarki, które zdążyły zobaczyć `noindex`, wrócą do indeksu po ponownym odwiedzeniu strony (można
   przyspieszyć w Search Console).

Wartości wyłączające: `false`, `0`, `no`, `off` (wielkość liter bez znaczenia). Cokolwiek innego = beta.
