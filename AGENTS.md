# AGENTS.md

## Purpose
Scrape burn-area/fire boundaries from the Vic Emergency GeoJSON feed, keep the
full history in SQLite, and reconstruct the features as they existed at any
past timepoint (for animating change over time). A small Express server exposes
this; the cron job in `src/server/app.ts` re-fetches every 10 minutes.

## Stack
TypeScript (CommonJS, run via `ts-node`), Node >=22. SQLite via
`better-sqlite3` + `Kysely` (query builder). `express@5`, `cron@5`, `axios`,
`glob`, `winston`. Migrations/codegen via `kysely-ctl` / `kysely-codegen`.

## Commands
- `npm run server:start` — Express API + cron (port 3000)
- `npm run db:migrate` / `npm run db:codegen` — apply migrations / regenerate `src/db.types.d.ts`
- `npm run download:import -- <glob...>` — import geojson files (test fixtures in `test-data/`)
- `npm run download:read-geojson [ISO_DATE]` — print feature collection at a timepoint
- `npm run download:show-all-timepoints` — list timepoints
- `npm run lint` / `npm run lint:fix`; `npx prettier --check .`

## Data model (`src/db.ts`)
Rows are never deleted — history is preserved with `created_at` / `removed_at`.
`feature` is the entity; `geometry` holds hashed geometry versions (a geometry
change deactivates the old row and inserts a new one). `import_job` records the
feed hash so unchanged feeds are skipped (`hashGeojson` ignores `properties`,
which churn every few seconds).

## Gotchas
- `sqlite3` was deliberately removed — it was unused and its native binary broke
  `npm install`. Do not re-add it. `better-sqlite3` is pinned to 12.x because
  `kysely-codegen` caps it below 13.
- TypeScript is 6.0.3, not 7.x — `typescript-eslint` does not support 7 yet.
- Paths in `.config/kysely.config.ts` are resolved relative to that file, hence
  `migrationFolder: "../src/migrations"`.
- `tsconfig.json` has no `include`, so a bare `tsc` also type-checks the
  untracked `vite-express-project/` scratch dir. Scope checks to `src` (+
  `.config`) instead.
- `data.sqlite` is local, gitignored history — don't mutate it while testing.
  Test the import pipeline against a throwaway DB (rename `data.sqlite`, run
  `db:migrate`, import `test-data/*.geojson`, then restore).
- `vite-express-project/` is untracked scratch and out of scope.

## Style
Enforced by prettier (`.prettierrc.json`) + ESLint flat config
(`eslint.config.mjs`). Keep diffs surgical; verify with `npx tsc` (scoped),
`npm run lint`, and a throwaway import before finishing.
