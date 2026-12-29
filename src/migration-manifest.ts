import * as initial from './migrations/2025-01-11 22-50-00 initial';
import * as incidents from './migrations/2026-12-27 00-30-00 incidents';
import * as fires from './migrations/2026-12-27 01-00-00 fires';
import * as authoredAt from './migrations/2026-12-27 02-00-00 feature-authored-at';
import * as weather from './migrations/2026-12-27 03-00-00 weather';
import * as weatherHistory from './migrations/2026-12-27 22-00-00 weather-history';
import * as cronReconcile from './migrations/2026-12-29 00-00-00 cron-reconcile';
import * as auth from './migrations/2026-12-29 01-00-00 auth';
import * as notifications from './migrations/2026-12-29 02-00-00 notifications';
import * as geometryArea from './migrations/2026-12-29 03-00-00 geometry-area';

export const migrations = {
    '2025-01-11 22-50-00 initial': initial,
    '2026-12-27 00-30-00 incidents': incidents,
    '2026-12-27 01-00-00 fires': fires,
    '2026-12-27 02-00-00 feature-authored-at': authoredAt,
    '2026-12-27 03-00-00 weather': weather,
    '2026-12-27 22-00-00 weather-history': weatherHistory,
    '2026-12-29 00-00-00 cron-reconcile': cronReconcile,
    '2026-12-29 01-00-00 auth': auth,
    '2026-12-29 02-00-00 notifications': notifications,
    '2026-12-29 03-00-00 geometry-area': geometryArea,
};
