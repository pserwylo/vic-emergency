import type { FeatureCollection } from 'geojson';

export type ActivityPoint = { time: number; areaKm2: number };

export async function fetchActivity(): Promise<ActivityPoint[]> {
    const response = await fetch('/api/features/activity');
    if (!response.ok) {
        throw new Error(`Failed to load activity (${response.status})`);
    }
    const json = (await response.json()) as { at: string; areaKm2: number }[];
    return json
        .map((point) => ({ time: Date.parse(point.at), areaKm2: point.areaKm2 }))
        .sort((a, b) => a.time - b.time);
}

export async function fetchTimepoints(): Promise<number[]> {
    const response = await fetch('/api/features/dates');
    if (!response.ok) {
        throw new Error(`Failed to load time points (${response.status})`);
    }
    const json = (await response.json()) as string[];
    return json.map((d) => new Date(d).getTime()).sort((a, b) => a - b);
}

export async function fetchFeatureCollection(at: number): Promise<FeatureCollection> {
    const date = new Date(at).toISOString();
    const response = await fetch(`/api/features/${date}/geojson`);
    if (!response.ok) {
        throw new Error(`Failed to load features (${response.status})`);
    }
    return (await response.json()) as FeatureCollection;
}

export async function fetchChanges(at: number): Promise<FeatureCollection> {
    const date = new Date(at).toISOString();
    const response = await fetch(`/api/features/${date}/changes`);
    if (!response.ok) {
        throw new Error(`Failed to load changes (${response.status})`);
    }
    return (await response.json()) as FeatureCollection;
}

export type WeatherSnapshot = {
    station: { wmo: number; name: string; lat: number; lon: number };
    observedAt: string;
    airTemp: number | null;
    apparentTemp: number | null;
    relHumidity: number | null;
    rainTrace: number | null;
    windDir: string | null;
    windDirDeg: number | null;
    windSpdKmh: number | null;
    gustKmh: number | null;
    distanceKm: number;
};

/** Latest BOM observation at or before `at` from the station nearest `lat`/`lng`, or null. */
export async function fetchWeather(
    at: number,
    lat: number,
    lng: number,
): Promise<WeatherSnapshot | null> {
    const query = new URLSearchParams({
        at: new Date(at).toISOString(),
        lat: String(lat),
        lng: String(lng),
    });
    const response = await fetch(`/api/weather?${query.toString()}`);
    if (!response.ok) {
        throw new Error(`Failed to load weather (${response.status})`);
    }
    return (await response.json()) as WeatherSnapshot | null;
}

export type FireListItem = {
    id: string;
    slug: string;
    kind: string;
    parent_fire_id: string | null;
    status: string;
    significance: string;
    significance_score: number;
    public_name: string | null;
    official_name: string | null;
    peak_area_km2: number;
    span_days: number;
    snapshot_count: number;
    first_seen_at: string;
    last_seen_at: string;
    created_at: string;
    updated_at: string;
    editor_owned: number;
    retired_at: string | null;
};

export type JobRun = {
    id: number;
    job: string;
    status: string;
    started_at: string;
    finished_at: string | null;
    summary: string | null;
    error: string | null;
};

export type FireName = { text: string; source: string };
export type FireEvent = {
    id: number | null;
    kind: string;
    detail: string | null;
    actor_id: string | null;
    at: string;
};
export type PressReference = {
    id: number | null;
    url: string;
    title: string;
    publisher: string | null;
    published_at: string | null;
    matched_term: string | null;
    relevance: number | null;
};
export type FireMember = {
    feature_id: string;
    location: string | null;
    authored_at: string | null;
    created_at: string;
    removed_at: string | null;
};

/** When a member was authored upstream, falling back to when we captured it. */
export const memberAuthoredAt = (
    member: Pick<FireMember, 'authored_at' | 'created_at'>,
): string => {
    if (member.authored_at == null) {
        return member.created_at;
    }
    // The feed's authored timestamp is date-only (midnight UTC). When we captured it that same
    // day, borrow the capture time so same-day snapshots stay distinct on the timeline.
    if (
        member.authored_at.endsWith('T00:00:00.000Z') &&
        member.authored_at.slice(0, 10) === member.created_at.slice(0, 10)
    ) {
        return member.created_at;
    }
    return member.authored_at;
};

export type FireDetail = FireListItem & {
    names: FireName[];
    events: FireEvent[];
    press: PressReference[];
};

async function getJson<T>(url: string): Promise<T> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Request failed (${response.status}): ${url}`);
    }
    return (await response.json()) as T;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        let message = `Request failed (${response.status}): ${url}`;
        try {
            const parsed = (await response.json()) as { error?: unknown };
            if (typeof parsed.error === 'string') {
                message = parsed.error;
            }
        } catch {
            /* keep generic message */
        }
        throw new Error(message);
    }
    return (await response.json()) as T;
}

export const fetchFires = (
    params: { status?: string | string[]; significance?: string; kind?: string } = {},
) => {
    const query = new URLSearchParams();
    if (params.status != null) {
        query.set('status', Array.isArray(params.status) ? params.status.join(',') : params.status);
    }
    if (params.significance != null) query.set('significance', params.significance);
    if (params.kind != null) query.set('kind', params.kind);
    const suffix = query.toString();
    return getJson<FireListItem[]>(`/api/fires${suffix === '' ? '' : `?${suffix}`}`);
};

export const fetchFire = (slug: string) => getJson<FireDetail>(`/api/fires/${slug}`);

export const fetchFireGeojson = (slug: string) =>
    getJson<FeatureCollection>(`/api/fires/${slug}/geojson`);

export const fetchFireMembers = (slug: string) =>
    getJson<FireMember[]>(`/api/fires/${slug}/members`);

export const postFireName = (slug: string, name: string, aliases: string[]) =>
    postJson<{ ok: boolean }>(`/api/fires/${slug}/name`, { name, aliases });

export const postFireStatus = (slug: string, status: string) =>
    postJson<{ ok: boolean }>(`/api/fires/${slug}/status`, { status });

export const postFireMembers = (
    slug: string,
    addFeatureIds: string[],
    removeFeatureIds: string[],
) => postJson<{ ok: boolean }>(`/api/fires/${slug}/members`, { addFeatureIds, removeFeatureIds });

export const postMerge = (fromIds: string[], intoId: string) =>
    postJson<{ ok: boolean }>(`/api/fires/merge`, { fromIds, intoId });

export const postSplit = (slug: string, featureIds: string[]) =>
    postJson<{ ok: boolean; id: string | null }>(`/api/fires/${slug}/split`, { featureIds });

export const fetchLatestJobRun = (job: string) => getJson<JobRun | null>(`/api/jobs/${job}/latest`);

export const fetchJobRuns = (job?: string) => {
    const suffix = job == null ? '' : `?job=${encodeURIComponent(job)}`;
    return getJson<JobRun[]>(`/api/jobs${suffix}`);
};

export type AuthUser = {
    id: string;
    username: string;
    role: 'editor' | 'admin';
    disabled_at: string | null;
    created_at: string;
    updated_at: string;
};

export const fetchMe = () => getJson<{ user: AuthUser | null }>('/api/auth/me');

export type NotificationItem = {
    id: number;
    kind: string;
    fire_id: string;
    slug: string;
    public_name: string | null;
    official_name: string | null;
    status: string;
    feature_count: number;
    created_at: string;
    read_at: string | null;
};

export type NotificationsResponse = {
    unread: NotificationItem[];
    recent: NotificationItem[];
};

export const fetchNotifications = () => getJson<NotificationsResponse>('/api/notifications');

export const markNotificationRead = (id: number) =>
    postJson<{ ok: boolean }>(`/api/notifications/${id}/read`, {});

export const dismissNotification = (id: number) =>
    postJson<{ ok: boolean }>(`/api/notifications/${id}/dismiss`, {});

export const login = (username: string, password: string) =>
    postJson<{ user: AuthUser }>('/api/auth/login', { username, password });

export const logout = () => postJson<{ ok: boolean }>('/api/auth/logout', {});

export const changePassword = (currentPassword: string, newPassword: string) =>
    postJson<{ ok: boolean }>('/api/auth/password', { currentPassword, newPassword });

export const fetchUsers = () => getJson<AuthUser[]>('/api/users');

export const createUser = (username: string, password: string, role: 'editor' | 'admin') =>
    postJson<AuthUser>('/api/users', { username, password, role });

export const resetUserPassword = (userId: string, password: string) =>
    postJson<{ ok: boolean }>(`/api/users/${userId}/password`, { password });

export const setUserRole = (userId: string, role: 'editor' | 'admin') =>
    postJson<AuthUser>(`/api/users/${userId}/role`, { role });

export const setUserDisabled = (userId: string, disabled: boolean) =>
    postJson<AuthUser>(`/api/users/${userId}/disabled`, { disabled });
