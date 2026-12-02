# AGENTS.md

Przewodnik dla agentów AI to [`CLAUDE.md`](CLAUDE.md): przeczytaj go w całości przed zmianą kodu. Ten plik tylko wskazuje drogę.

**Kolejność czytania (ta sama w `CLAUDE.md` i `docs/README.md`):** ten plik → [`CLAUDE.md`](CLAUDE.md) (w całości) → [`docs/README.md`](docs/README.md) (mapa dokumentacji) → [`docs/operations/START.md`](docs/operations/START.md) (gdy praca dotyka produkcji) → [`docs/operations/STATUS.md`](docs/operations/STATUS.md) → dokument tematu.

- Mapa dokumentacji: [`docs/README.md`](docs/README.md).
- Stan i otwarte prace: [`docs/operations/STATUS.md`](docs/operations/STATUS.md); decyzje właściciela: [`docs/operations/DECYZJE-PRODUKTOWE.md`](docs/operations/DECYZJE-PRODUKTOWE.md).
- Zmiany małe i izolowane, na gałęzi, PR do `main`, zielone CI (GitHub `ci.yml` i lokalne `scripts/ops/local-ci.mjs`). Scalanie i wdrożenie na produkcję bez pytania o zgodę, po zielonym CI, z backupem przed i rollbackiem w gotowości (`CLAUDE.md`).
- Dokumenty opisują stan obecny; historia jest w git; raportów z sesji nie zapisujemy w repo (wyjątek: [`docs/audit/2026-11-01-platform-research/`](docs/audit/2026-11-01-platform-research/README.md)).
- **Logo:** hasło „przywróć okularki” = `BRAND_LOGO_VARIANT = "glasses"` w `lib/ui-flags.ts` (dziś tak jest), „przywróć nowe logo” = `"wordmark-blue"`; jedna komenda `npm run logo -- <wariant>`. Kopia zasobów okularków: `public/brand/archive/glasses/`. Opis: [`docs/architecture/brand-and-ui.md`](docs/architecture/brand-and-ui.md).
