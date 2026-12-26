# AGENTS.md

Przewodnik dla agentów AI to [`CLAUDE.md`](CLAUDE.md): przeczytaj go w całości przed zmianą kodu. Ten plik tylko wskazuje drogę.

**Kolejność czytania (ta sama w `CLAUDE.md` i `docs/README.md`):** ten plik → [`CLAUDE.md`](CLAUDE.md) (w całości) → [`docs/README.md`](docs/README.md) (mapa dokumentacji) → [`docs/operations/START.md`](docs/operations/START.md) (gdy praca dotyka produkcji) → [`docs/operations/STATUS.md`](docs/operations/STATUS.md) → dokument tematu.

- Mapa dokumentacji: [`docs/README.md`](docs/README.md).
- Stan i otwarte prace: [`docs/operations/STATUS.md`](docs/operations/STATUS.md); decyzje właściciela: [`docs/operations/DECYZJE-PRODUKTOWE.md`](docs/operations/DECYZJE-PRODUKTOWE.md).
- Zmiany małe i izolowane, na gałęzi, PR do `main`, zielone CI na GitHubie (`ci.yml`; lokalnego nie uruchamiaj). Scalanie i wdrożenie: `scripts/ops/ship.sh <PR>`, na produkcję bez pytania o zgodę, po zielonym CI, z backupem przed i rollbackiem w gotowości (`CLAUDE.md`).
- Dokumenty opisują stan obecny; historia jest w git; raportów z sesji nie zapisujemy w repo (wyjątek: [`docs/audit/2026-11-01-platform-research/`](docs/audit/2026-11-01-platform-research/README.md)).
- **Logo:** hasło „przywróć okularki” = `BRAND_LOGO_VARIANT = "glasses"` w `lib/ui-flags.ts` (dziś tak jest), „przywróć nowe logo” = `"wordmark-blue"`; jedna komenda `npm run logo -- <wariant>`. Kopia zasobów okularków: `public/brand/archive/glasses/`. Opis: [`docs/architecture/brand-and-ui.md`](docs/architecture/brand-and-ui.md).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
