import { db } from './db';

export type ActivityPoint = { at: string; areaKm2: number };

/** Total active burn-area hectares over time, as a step series at each geometry change. */
export const getActivitySeries = async (): Promise<ActivityPoint[]> => {
    const rows = await db
        .selectFrom('geometry')
        .select(['created_at', 'removed_at', 'area_km2'])
        .where('area_km2', '>', 0)
        .execute();

    const deltas = new Map<number, number>();
    const addDelta = (time: number, delta: number) => {
        if (!Number.isFinite(time)) {
            return;
        }
        deltas.set(time, (deltas.get(time) ?? 0) + delta);
    };

    for (const row of rows) {
        addDelta(Date.parse(row.created_at), row.area_km2);
        if (row.removed_at != null) {
            addDelta(Date.parse(row.removed_at), -row.area_km2);
        }
    }

    let running = 0;
    return [...deltas.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([time, delta]) => {
            running = Math.max(0, running + delta);
            return {
                at: new Date(time).toISOString(),
                areaKm2: Math.round(running * 100) / 100,
            };
        });
};
