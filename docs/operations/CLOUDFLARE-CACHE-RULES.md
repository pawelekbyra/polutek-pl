# Cloudflare: reguły cache dla obrazów (do ustawienia ręcznie)

Powód: audyt kosztów 2026-12-20. `/_next/image` zwraca `Cache-Control: public, max-age=...`, ale Cloudflare nie trzyma odpowiedzi
(`cf-cache-status: DYNAMIC`, bo URL nie ma rozszerzenia pliku), więc każdy widz każe serwerowi przeliczać miniaturę (sharp, jeden proces Node).
Kod już ustawia `images.minimumCacheTTL` na 31 dni (`next.config.mjs`). Zostaje reguła po stronie Cloudflare (nie jest w repo):

Cloudflare, strefa pawelperfect / polutek, Caching > Cache Rules > Create rule
- Nazwa: `next-image-cache`
- Warunek: `(http.request.uri.path eq "/_next/image")` (opcjonalnie dodaj `or starts_with(http.request.uri.path, "/api/avatars/")`)
- Cache eligibility: **Eligible for cache**
- Edge TTL: **Use cache-control header if present, bypass cache if not** (TTL z aplikacji, 31 dni)
- Browser TTL: Respect origin
- Cache key: zostaw domyślny, **z ciągiem zapytania** (url, w, q to różne warianty); bez ciasteczek

Weryfikacja: `curl -sI "https://<domena>/_next/image?url=...&w=640&q=75"` dwa razy; drugi raz `cf-cache-status: HIT`.
Zmiana źródła obrazu = nowy URL (inna miniatura), więc długi TTL nie pokaże starej grafiki.

## Limit pamięci Node (zmiana w compose)
`deploy/serwerek/docker-compose.yml` dostaje `NODE_OPTIONS=--max-old-space-size=640` dla `app` (limit kontenera 1 GiB). Produkcyjna kopia compose leży
na serwerze (`/opt/serwerek/apps/polutek/docker-compose.yml`): po wdrożeniu trzeba tam wstawić tę samą linię w `environment:` usługi `app` i wykonać
`docker compose up -d --no-deps app`.
