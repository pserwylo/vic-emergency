# AGENTS.md

## Purpose
Scrape Vic Emergency burn-area boundaries, incidents, and BOM weather into SQLite, keep full
history, and serve an interactive React/Leaflet map plus an unlisted editorial area for grouping
burn-area snapshots into fires. Express API + cron live in `src/server/app.ts`; client in
`src/client/` (Vite root, builds to `dist/client`).

## Commands
- `npm run server:start` — Express API + cron (port 3000); `npm run client:dev` — Vite dev server
  (port 5173, proxies `/api` to 3000).
- `npm run typecheck` — checks backend (`tsconfig.json`) and client (`src/client/tsconfig.json`).
  Use this instead of bare `tsc`; the two projects have different module/JSX settings.
- `npm run lint` / `npm run lint:fix`; `npx prettier --check .`
- `npm run db:migrate` / `npm run db:codegen` — apply migrations / regenerate `src/db.types.d.ts`.
  `db:codegen` reads the live `data.sqlite` schema, so migrate first.
- `npm run download:import -- <glob...>` — import geojson files (fixtures in `test-data/`).
- `npm run download:read-geojson [ISO_DATE]` / `download:show-all-timepoints` — inspect history.
- `npm run fires:seed` (safe to re-run; confirmed fires survive), `npm run press:ingest`,
  `npm run weather:fetch`.
- `npm run server:build` — compile server to `build/`; `npm run client:build` — bundle to
  `dist/client`. No test suite exists; verify with typecheck, lint, and a throwaway import.

## Data model (`src/db.ts`)
Rows are never deleted — history is preserved with `created_at` / `removed_at`. `feature` is the
entity; `geometry` holds hashed geometry versions (a change deactivates the old row and inserts a
new one); reappearing features/incidents are reactivated. `import_job` records the feed hash so
unchanged feeds are skipped (`hashGeojson` ignores `properties`, which churn every few seconds).
Incidents keep hashed `incident_version` rows; weather uses `weather_station` /
`weather_observation` (deduped on `wmo, observed_at`) and `weather_fetch`. Fire grouping/naming
lives in `src/fires/` backed by `fire*` tables; editorial writes record an actor from the
`x-actor-handle` header.

## Gotchas
- `sqlite3` was deliberately removed — it was unused and its native binary broke
  `npm install`. Do not re-add it. `better-sqlite3` is pinned to 12.x because
  `kysely-codegen` caps it below 13.
- TypeScript is 6.0.3, not 7.x — `typescript-eslint` does not support 7 yet.
- Paths in `.config/kysely.config.ts` are resolved relative to that file, hence
  `migrationFolder: "../src/migrations"`.
- `data.sqlite` is local, gitignored history — don't mutate it while testing. Test the import
  pipeline against a throwaway DB (rename `data.sqlite`, run `db:migrate`, import
  `test-data/*.geojson`, then restore).
- Docker image compiles server (`build/`) and client (`dist/client`), prunes dev deps, and runs
  `node build/bin/migrate.js` before `node build/server/app.js`. Pushing a `v*` tag publishes to
  GHCR via `.github/workflows/docker-publish.yml`.

## Style
Enforced by prettier (`.prettierrc.json`) + ESLint flat config (`eslint.config.mjs`). Keep diffs
surgical; verify with `npm run typecheck`, `npm run lint`, and a throwaway import before finishing.
