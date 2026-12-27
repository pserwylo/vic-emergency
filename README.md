# Vic Emergency Burn Areas

Scrapes burn-area boundaries from the Vic Emergency GeoJSON feed, keeps the full history in
SQLite, and serves an interactive map (React + Leaflet) that reconstructs features as they existed
at any past time point.

## Requirements

- Node.js >= 22
- npm

## Setup

```bash
npm install
npm run db:migrate
```

Optionally load the test fixtures:

```bash
npm run download:import -- 'test-data/*.geojson'
```

## Development

Run the two processes side by side, each in its own terminal.

Backend — Express API plus the scraper cron (port 3000):

```bash
npm run server:start
```

The cron re-fetches the feed every 10 minutes and writes to `data.sqlite`.

Frontend — Vite dev server with hot reload (port 5173), proxying `/api` to the backend:

```bash
npm run client:dev
```

Then open http://localhost:5173.

## Other commands

- `npm run typecheck` — type-check backend and frontend
- `npm run lint` / `npm run lint:fix`
- `npm run client:build` — build the static frontend to `dist/client`
- `npm run client:preview` — preview the built frontend
- `npm run db:codegen` — regenerate `src/db.types.d.ts` from the schema
- `npm run fires:seed` — regroup burn-area snapshots into suggested fires (safe to re-run)
- `npm run press:ingest` — attach keyless news references to significant fires

## Editorial (fires)

Grouping and naming live in an unlisted editorial area, backed by the `fire*` tables. The seed
job derives candidate fires from the snapshot history; editors confirm, name, merge, split or
mark them insignificant. Confirmed fires survive a re-seed.

- `/` — public explorer
- `/fires/:slug` — shareable per-fire page
- `/editorial` — review queue (unlisted, `noindex`)
- `/editorial/fires/:slug` — name / merge / split / history workbench
- `/stories`, `/stories/:slug`, `/events/:slug` — placeholders for the published-journalism north star

See `docs/editorial-plan.md` for the design.

## Deployment

The container image includes the backend _and_ the built static frontend; the server serves both
on a single port. Pushing a `v*` tag publishes it to GHCR via `.github/workflows/docker-publish.yml`.

```bash
docker pull ghcr.io/pserwylo/vic-emergency:1.2.3
docker run -p 3000:3000 -v "$PWD/data.sqlite:/app/data.sqlite" ghcr.io/pserwylo/vic-emergency:1.2.3
```

Then open http://localhost:3000. To build locally instead, use `docker build -t vic-emergency .`.

The image builds the frontend and compiles the server at build time, then applies any pending
database migrations before serving. Mounting `data.sqlite` keeps the collected history across
container restarts; omit the mount to start fresh.
