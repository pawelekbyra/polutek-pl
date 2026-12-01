# pawelperfect.com

Platforma wideo z kanałem właściciela i zakładaniem kanałów na zaproszenie: <https://www.pawelperfect.com> (beta, `noindex`).

- Filmy są darmowe: część publiczna, część po założeniu darmowego konta. Wybrane filmy należą do płatnego Premium (Stripe, dostęp na 30 dni albo 3 miesiące; dziś na kluczach testowych).
- Napiwek jest dobrowolny, tylko dla posiadaczy aktywnego Premium, i niczego nie odblokowuje.
- Nie sprzedajemy cudzych treści i nie robimy wypłat dla twórców. Profil produktu: [`docs/operations/DECYZJE-PRODUKTOWE.md`](docs/operations/DECYZJE-PRODUKTOWE.md).
- Komentarze czytają wszyscy; pisanie i reakcje wymagają konta.

## Stos

Next.js 16 (App Router), React 19, TypeScript, Prisma, PostgreSQL 17, Better Auth, Stripe, Amazon SES (awaryjnie Resend).
Wideo: własny HLS (oryginały i rendycje w prywatnych bucketach Cloudflare R2, kodowanie we własnym kontenerze,
dostarczanie przez Cloudflare Worker). Hosting: jeden serwer Hetzner, Docker Compose, Cloudflare Tunnel.

## Dokumentacja

| Co | Gdzie |
|---|---|
| Przewodnik dla agentów AI i zasady, których nie wolno łamać | [`CLAUDE.md`](CLAUDE.md) |
| Mapa dokumentacji, architektura w skrócie, „od czego zacząć” | [`docs/README.md`](docs/README.md) |
| Stan i otwarte prace | [`docs/operations/STATUS.md`](docs/operations/STATUS.md) |
| Wydania i rollback | [`docs/operations/RELEASE-PROCESS.md`](docs/operations/RELEASE-PROCESS.md) |
| Serwer, kopie zapasowe, crony | [`docs/operations/SERWEREK.md`](docs/operations/SERWEREK.md) |

## Praca lokalna

```bash
npm ci
cp .env.example .env   # uzupełnij wartości (nigdy prawdziwe sekrety w repo)
npx prisma generate
npm run dev            # strona; panel: npm run admin:dev
```

Przed PR: `node scripts/ops/local-ci.mjs` ([`docs/operations/LOCAL-CI.md`](docs/operations/LOCAL-CI.md)) i `npm run quality:docs`.
Źródłem prawdy jest GitHub (`main`); każdy PR sprawdza też GitHub Actions ([`docs/operations/CI.md`](docs/operations/CI.md)).
Wdrożenie bez pytania o zgodę (po zielonym CI, z backupem przed i rollbackiem): [`docs/operations/RELEASE-PROCESS.md`](docs/operations/RELEASE-PROCESS.md).
