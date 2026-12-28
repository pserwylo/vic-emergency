# AGENTS.md

## Purpose

Scrape Vic Emergency burn-area boundaries, incidents, and BOM weather into SQLite, keep full
history, and serve an interactive React/Leaflet map plus an unlisted editorial area for grouping
burn-area snapshots into fires. Express API + cron live in `src/server/app.ts`; client in
`src/client/` (Vite root, builds to `dist/client`).

## Commands

- `npm run dev` — runs backend (`node --watch` + ts-node) and Vite together via `concurrently`
  (ports 3000 / 5173); `npm run server:start` / `npm run client:dev` run them individually.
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
`x-actor-handle` header. `feature.authored_at` is the feed's date-only `properties.created`
(midnight UTC); `feature.created_at` is our capture time. Grouping keys off
`authored_at ?? created_at`; the client's `memberAuthoredAt` keeps the authored date but uses
`created_at` when both are the same day so same-day snapshots stay distinct on timelines.

## Client structure (`src/client/`)

- `lib/api.ts` holds all API types/fetchers (`fetchFire`, `fetchFireMembers`, `fetchFireGeojson`,
  etc.) and `memberAuthoredAt`, the single place that reconciles a member's upstream `authored_at`
  with our capture `created_at`.
- `components/MapView.tsx` owns the Leaflet map: `initialBounds` fits once at mount, optional
  `zoomBounds` refits whenever a new array is passed (buttons pass a fresh array to re-zoom).
  `components/useFireSnapshot.ts` derives timeline `times` and the visible feature collection from
  members + cursor; `components/FireSlider.tsx` is the shared range slider.
- Public fire page is `views/FirePage.tsx`; unlisted editorial area is `editorial/` (`QueuePage`
  candidate grid, `WorkbenchPage` per-fire timeline/merge/split/name controls). The workbench
  timeline and member list both come from `/api/fires/:slug/members` + `/geojson`.
- `lib/time.ts` has the shared `formatDate` / `formatFull` / `formatTime` formatters and playback
  speeds; `lib/url.ts` handles share-state query params and `BBox` tuples `[west, south, east, north]`.

## Gotchas

- Use `src/logger.ts` (Winston) for app logs, not `console.log`.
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
