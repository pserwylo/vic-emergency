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

## Deployment

The container image includes the backend _and_ the built static frontend; the server serves both
on a single port.

```bash
docker build -t vic-emergency .
docker run -p 3000:3000 -v "$PWD/data.sqlite:/app/data.sqlite" vic-emergency
```

Then open http://localhost:3000.

The image runs `npm run client:build` at build time and `npm run server:start` at runtime. Mounting
`data.sqlite` keeps the collected history across container restarts; omit the mount to start fresh.
