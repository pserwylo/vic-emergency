# Editorial interface — implementation plan

Status: draft. Companion to `TODO.md` (the published-journalism north star).

## 1. Goals

- Turn the raw `feature`/`geometry` snapshots into curated **fires** that can be named,
  merged, split, grouped into complexes, and marked insignificant.
- Make the grouping **suggested by data, decided by humans**, with the reasons shown.
- Support the eventual north star: published, scrollable, interactive journalism built from
  the same fire/time data; plus shareable per-fire deep links.
- Start with **no authentication** and no assumption of user accounts, without precluding them.

### Non-goals (for now)

- User accounts, roles, permissions.
- Real-time collaboration.
- Re-publishing news article bodies (store links + metadata only).

## 2. The problem, restated from the data

Confirmed against `data.sqlite` (877 candidate clusters, cross-validated against CFA/VicEmergency
and news):

- 1 `feature` = 1 polygon snapshot. Geometry changes mint a new `feature.id`, so a real fire is
  hundreds of unlinked rows.
- `feature.location` is the JSOP operational name (`Berrys Lane`, `Walwa - River Road`,
  `Goulburn 134 - Boho - ...`). It is the strongest single grouping key, but it churns on merge
  and is absent for `Unnamed Fire - <incidentNo>`.
- Significance is heavily skewed: 11 MAJOR (>=100 km2), 18 NOTABLE (10-100), 45 MINOR (1-10),
  **803 BLIP (<1 km2)**. The MAJOR tier is ~92% of all burnt area.
- The significance cut-off that matches the official "significant fires" lists is ~10 km2.

Therefore the tool must (a) propose clusters, (b) auto-rank significance, (c) let humans focus on
~30-50 fires, not 877.

## 3. Data model

New tables (append-only, matching the existing `feature`/`geometry` style).

```
fire
  id              text pk            -- stable surrogate, e.g. 'f_2026_longwood'
  slug            text unique        -- url fragment, e.g. 'longwood-berys-lane'
  kind            text               -- 'fire' | 'complex'
  parent_fire_id  text null          -- complexes group fires
  status          text               -- 'suggested'|'confirmed'|'insignificant'|'merged'
  significance    text               -- 'major'|'notable'|'minor'|'insignificant'
  significance_score real            -- explainable, see section 4
  public_name     text null          -- editor-facing name, e.g. 'Longwood fire'
  official_name   text null          -- agency name from CFA/VicEmergency
  first_seen_at   datetime
  last_seen_at    datetime
  created_at      datetime
  updated_at      datetime

fire_name                          -- every observed name + human-entered aliases
  fire_id         text
  text            text               -- 'Berrys Lane Longwood - Berrys Lane Longwood'
  source          text               -- 'feed' | 'editor' | 'official' | 'news'
  created_at      datetime

fire_member                        -- which snapshots belong to a fire
  fire_id         text
  feature_id      text
  method          text               -- 'seed' | 'editor' | 'external'
  confidence      real null
  created_at      datetime

fire_event                         -- append-only history of editorial actions
  id              integer pk
  fire_id         text
  kind            text               -- 'created'|'renamed'|'merged'|'split'|'insignificant'|'restored'|'complex-member'
  detail          text               -- json payload
  at              datetime
  actor_id        text null          -- see section 9 (starts null)

press_reference                    -- news cross-validation evidence
  id              integer pk
  fire_id         text null
  url             text unique
  title           text
  publisher       text               -- 'abc.net.au' | 'cfa.vic.gov.au' | ...
  published_at    datetime null
  matched_term    text
  relevance       real
  created_at      datetime
```

Design notes:

- **Never delete.** Merge/split/insignificant are events, not destructive edits; recompute the
  materialised `fire` row from `fire_member` + `fire_event`.
- A seed job (section 5) writes `fire` (status `suggested`), `fire_member`, `fire_name`.
- `kind='complex'` + `parent_fire_id` models things like "Otway Complex", "Mallee Complex",
  "Gariwerd/Grampians", "Dargo–Wonnangatta Complex", which the data already implies.
- We do **not** store feed snapshots here; snapshots stay in `feature`/`geometry`.

## 4. Significance engine

A single deterministic function over a fire's members, stored on `fire` and surfaced in the UI:

```
score =
    log10(peak_area_km2 + 1) * w1
  + log10(days_span + 1)     * w2
  + log10(snapshot_count + 1)* w3
  + locality_hit             * w4   // centroid within N km of a known locality
  + incident_feed_present    * w5   // fireNo survived in the incident feed
```

- Tiers map to `significance`: major >=100 km2, notable 10-100, minor 1-10, insignificant <1.
  These thresholds reproduce the official significant-fire lists (validated against CFA).
- `locality_hit` matters because impact is not only size (Gaffneys Creek–A1 Mine is ~12 km2 but
  made the official list). Needs a localities gazetteer (see open questions).
- Every input is displayed in the UI ("1,592 km2, 44 days, 136 updates, near Alexandra") so an
  editor can see *why* something is ranked and override the tier.

## 5. Backend

### 5.1 Grouping / seeding job

Recompute suggestions on demand (script + admin endpoint), not on every cron tick:

- Chain snapshots by space + time (bbox overlap/near <=2 km, gap <=20 days, using `created_at`
  only — `removed_at` is feed persistence, not fire end).
- Merge clusters sharing a `location` within 45 days and 100 km (cleans up re-emission artifacts).
- Emit `fire`/`fire_member`/`fire_name` as `status='suggested'`.
- Never overwrite `confirmed`/`insignificant` fires.

This is the analysis already prototyped in this session; it moves into `src/`.

### 5.2 API

Read (public, consumed by the map and the fire pages):

```
GET /api/fires                         ?season=&tier=&status=
GET /api/fires/:slug
GET /api/fires/:slug/members           -> snapshot timeline (ids + times)
GET /api/fires/:slug/geojson           -> reconstructed feature collection
GET /api/fires/:slug/press             -> press_reference rows
GET /api/fires/:slug/events            -> audit/history
```

Publish/build (serves the north-star story pages):

```
GET /api/stories
GET /api/stories/:slug
```

Write (editorial; unauthenticated for now — see section 9):

```
POST   /api/fires/:slug/name           { name, aliases[] }
POST   /api/fires/:slug/status         { status: 'confirmed'|'insignificant' }
POST   /api/fires/merge                { fromIds[], intoId? }
POST   /api/fires/:slug/split          { featureIds[] }
POST   /api/fires/:slug/members        { addFeatureIds[], removeFeatureIds[] }
POST   /api/fires/:slug/press          { url, ... }   // manual link attach
POST   /api/jobs/recompute-suggestions
```

Server changes required:

- **SPA fallback**: express must return `index.html` for non-`/api` paths so client routes work
  on hard refresh and shared links. Today everything is a single page driven by `location.hash`.
- **Robots/noindex** for `/editorial` while it is unlisted.

### 5.3 News ingestion (answering "how does the backend get these?")

All MVP sources are **public and key-free** (verified this session):

| Source | Mechanism | Auth | Notes |
|---|---|---|---|
| Google News RSS | `news.google.com/rss/search?q=<term>&hl=en-AU&gl=AU&ceid=AU:en` | none | Works now. Best per-fire keyword search. 100 results max per query. |
| ABC News RSS | `abc.net.au/news/feed/<topicId>/rss.xml` | none | Works now. Good for broad/topical ingestion. |
| CFA / VicEmergency pages | HTML scrape of the "Significant fires" page, community newsletters | none | **CFA news RSS is behind Cloudflare (403)**; scrape with a normal browser UA and cache hard. You said assume CFA notable fires are pullable — this is the page to pull. |
| Guardian Open Platform | `content.guardianapis.com` | **free key** (registration) | Optional upgrade; full-text search, generous quota. |
| NewsAPI / Bing / SerpAPI | HTTP | **paid key** | Optional later, not MVP. |

Design:

- A `press_ingest` job runs per candidate/confirmed fire (name + locality + date window),
  writes `press_reference` rows, deduped by URL.
- Store **metadata + link only** (title, url, publisher, published_at) — never article bodies.
  This avoids copyright issues and keeps storage tiny.
- Relevance score from term match + date proximity to the fire window; shown to the human for
  the cross-validation confirmation step (never auto-assigns the public name).
- Respect rate limits and robots; cache responses; back off on 4xx/5xx. No keys for MVP.
- The CFA significant-fires list is imported once per season as an `official_name` reference,
  which is what makes the cross-validation check ("Validated by CFA 2025-26 list") possible.

## 6. UI toolkit: recommendation

**Recommend MUI (Material UI), scoped to the editorial area only.**

Context: today's client is plain CSS + Leaflet + lucide-react, no component library. The editorial
workbench needs a lot of structured widgets that MUI ships out of the box and reactstrap does not:

- Queue/data grid: **MUI X DataGrid** (sorting, filtering, row selection).
- Alias entry with chips: **MUI Autocomplete**.
- Dialogs (merge/split), Drawers (inspector), Snackbars (save feedback), Tabs, Tooltips, forms.
- React 19 support: MUI v6.1+/v7 supports React 19. **reactstrap's React 19 support is
  uncertain and would need verifying**; it also needs react-table, react-select, etc. bolted on
  to reach parity, which is more glue than a design system.

Costs and mitigations:

- MUI is heavy (Emotion runtime). **Do not put it in the public map bundle.** Lazy-load the
  editorial route (`React.lazy`) so `/` and `/fires/:slug` keep the current lightweight bundle and
  the workbench chunk pulls in MUI only when an editor opens it.
- Keep the public map's existing hand-rolled CSS to avoid a visual rewrite and bundle bloat.
- If the team specifically wants zero heavy dependencies, reactstrap + react-table + react-select
  is the lighter-but-more-assembly alternative; MUI is the better default here.

## 7. Routing (holistic)

The client currently has no router; view state lives in the hash (`#bbox=...&t=...`) for sharing.
We need real routes so editorial, share and published views can coexist and be deep-linked.

**Use React Router (v7)**, paths for *what you're looking at*, query string for *how it's framed*
(transient view state). Move share state from `#hash` to `?query`.

Route map:

```
/                                   Public explorer (map + timeline)  [current app, lightweight]
/fires/:slug                        Public fire page — "share this fire"
/fires/:slug/at/:timestamp          Deep link to a timepoint in that fire
/events/:slug                       Public complex/event page (e.g. 'otway-complex', 'mallee-complex')
/stories/:slug                      Published interactive journalism (north star)

/editorial                          Review queue (unlisted, noindex)
/editorial/fires/:id                Fire inspector (map + members + names + events + press)
/editorial/fires/:id/merge          Merge flow
/editorial/sources                  News/reference review
```

Query params for transient framing (identical across all views):

```
?bbox=lng,lat,lng,lat&from=<ms>&to=<ms>&t=<ms>&speed=<n>&play=1&loop=1
```

Transitions:

- **Main view -> editorial**: click a polygon on `/` opens `/fires/:slug`; that page has an
  "Open in editorial" affordance -> `/editorial/fires/:id`. Editors bookmark `/editorial`
  directly. Later, gate `/editorial/*` behind auth without changing any URLs.
- **Main view -> share**: the current "copy link" becomes `/fires/:slug?t=...&bbox=...`, a stable,
  human-readable link (vs the opaque `#bbox`). This satisfies the TODO "Share a link to a fire".
- **Published story**: a `story` is an ordered list of scenes; each scene references a
  `fire_id` + time range + camera, so the scrollytelling page is stitched from the same fire data
  and re-uses the same viewer components. Editors can deep-link previews (`/stories/:slug?scene=2`).
- **Slugs over ids in public URLs**; ids in editorial URLs. Slugs are stable even if grouping is
  later refined.

Server: add the SPA fallback (section 5.2) so these paths resolve on refresh; keep `/api/*` ahead
of it.

## 8. Editorial UX

**Screen: Fire workbench** (`/editorial` + `/editorial/fires/:id`).

- **Queue (left):** candidate fires grouped by season/event, sorted by `significance_score`. Row:
  area sparkline, peak area, duration, name status, review state. **All 803 blips collapse into
  one "Insignificant" bucket** with a bulk confirm — they never clutter the list.
- **Map + timeline (centre):** the fire's member snapshots on the existing time slider, with
  neighbouring clusters ghosted so a merge is an informed click.
- **Inspector (right):**
  - Name: public name field pre-filled from the dominant `fire_name`; **type-ahead seeded from
    news/CFA names**; alias chips from every observed `location` variant.
  - Significance: the score inputs, with an override.
  - Actions: **Confirm**, **Rename**, **Merge**, **Split**, **Mark insignificant**, **Make
    complex member**.
  - Cross-validation: `press_reference` list + official-name/last-CFA-list match, each
    confirmable.
  - History: `fire_event` timeline.
- **Provenance display:** each event shows what/when/who — where "who" is a placeholder
  ("editor (unattributed)") until accounts exist (section 9).

Design intent: reduce human decisions from 877 to roughly 30-50, ordered so the significant fires
surface first.

## 9. Provenance without accounts

The schema is actor-aware from day one; identity is optional and additive.

- **Stage 0 (now):** no auth. `fire_event.actor_id` is `null`; the UI labels edits
  "editor (unattributed)". Everything still records *what*, *when* and *why* (`detail`).
- **Stage 0.5 (cheap, optional):** a random `localStorage` UUID sent as `X-Actor-Handle`, stored
  on the event. Not an account, not personal — just lets a browser undo/attribute its own session
  across an afternoon. Clearly labelled as non-identifying.
- **Stage 1 (later, gated):** add an auth provider; map a real user to `actor_id`. Because events
  already reference `actor_id`, this is a join, not a migration. Optionally "claim" the local
  handle to backfill a person's history.

Non-goal: roles/permissions now. But keep write endpoints on a distinct `/api/...` surface that
can be wrapped in auth later without moving them.

## 10. Phased rollout

1. **Significance + read-only queue.** Seed job, `fire*` tables, `GET /api/fires`, MUI queue +
   map. No writes. Success = the 30-50 significant fires surface, blips collapsed.
2. **Naming + history (anonymous).** Rename/alias/confirm/insignificant + `fire_event`, React
   Router routes, SPA fallback. Success = an editor can curate a season and see a history.
3. **Merge/split + complexes.** The genuinely ambiguous cases.
4. **News cross-validation.** `press_ingest` (Google News + ABC RSS + CFA list), reference
   panel, confirm links.
5. **Share + published stories.** `/fires/:slug` public page and the `/stories/:slug`
   scrollytelling shell (north star).
6. **Auth (optional).** Gate `/editorial/*`; activate `actor_id`.

## 11. Open questions / decisions needed

- Locality gazetteer for `locality_hit` (population, town names) — which dataset?
- Slug strategy when a fire is renamed or merged (stable id + regenerated slug?).
- Do complexes get their own significance score, or just aggregate children?
- Retention: recompute suggestions on every import, or only nightly/on-demand?
- Guardian Open Platform key: worth it now, or stay key-free until phase 4?
