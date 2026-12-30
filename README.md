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

## Management (fires)

Grouping and naming live in an unlisted management area, backed by the `fire*` tables. The seed
job derives candidate fires from the snapshot history; editors confirm, name, merge, split or
mark them insignificant. Confirmed fires survive a re-seed.

- `/` — public home page with featured confirmed fires
- `/map` — public explorer
- `/fires/:slug` — shareable per-fire page (logged-in editors also get an “Edit fire” link)
- `/manage` — candidate fires queue (unlisted, `noindex`)
- `/manage/fires/:slug` — name / merge / split / history workbench
- `/stories`, `/stories/:slug`, `/events/:slug` — placeholders for the published-journalism north star

See `docs/editorial-plan.md` for the design.

## Deployment

The container image includes the backend _and_ the built static frontend; the server serves both
on a single port. Pushing a `v*` tag publishes it to GHCR via `.github/workflows/docker-publish.yml`.

```bash
touch data.sqlite
docker run -d --name vic-emergency \
  -p 3000:3000 \
  -v "$PWD/data.sqlite:/app/data.sqlite" \
  -e VIC_BOOTSTRAP_ADMIN_USERNAME=admin \
  -e VIC_BOOTSTRAP_ADMIN_PASSWORD='at-least-12-characters' \
  ghcr.io/pserwylo/vic-emergency:1.2.3
```

Then open http://localhost:3000. To build locally instead, use `docker build -t vic-emergency .`.

The image builds the frontend and compiles the server at build time, then applies any pending
database migrations before serving. Mounting `data.sqlite` keeps the collected history across
container restarts; omit the mount to start fresh. The mounted file must be writable by the
container's `node` user (uid 1000).

### Users and sign-in

- The `VIC_BOOTSTRAP_ADMIN_USERNAME` / `VIC_BOOTSTRAP_ADMIN_PASSWORD` variables create an initial
  admin **only when the database has no users**. Passwords must be at least 12 characters. They
  are safe to leave set, but can be removed after first boot.
- Sign in at `/manage` (admins can add more users under `/manage/users`). There is no public link
  to `/manage`.
- To manage users from the CLI:

```bash
docker exec -it vic-emergency node build/bin/users.js add alice --role editor
docker exec -it vic-emergency node build/bin/users.js list
docker exec -it vic-emergency node build/bin/users.js reset-password alice
```

Other commands: `set-role`, `disable`, `enable`. Run without arguments for usage.

- Login cookies are persistent (`HttpOnly`, `SameSite=Lax`) and default to `Secure` in the image.
  Behind HTTPS that works as-is; for plain HTTP/local testing add `-e VIC_COOKIE_SECURE=false` or
  the browser will not send the session cookie.
