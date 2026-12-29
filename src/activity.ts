import { db } from './db';

export type ActivityPoint = { at: string; areaKm2: number };

const DAY_MS = 86_400_000;

const dayStartOf = (time: number): number => Math.floor(time / DAY_MS) * DAY_MS;

const toDayKey = (time: number): string => new Date(dayStartOf(time)).toISOString();

/** Burn area reported by new/changed boundaries on each day, optionally smoothed. */
export const getActivitySeries = async (smoothingDays = 7): Promise<ActivityPoint[]> => {
    const rows = await db
        .selectFrom('geometry')
        .select(['feature_id', 'created_at', 'removed_at', 'area_km2'])
        .execute();

    if (rows.length === 0) {
        return [];
    }

    // For each day, count each feature once at its largest reported area that day.
    const areasByDay = new Map<string, Map<string, number>>();
    let minTime = Infinity;
    let maxTime = -Infinity;
    for (const row of rows) {
        const created = Date.parse(row.created_at);
        if (Number.isFinite(created)) {
            minTime = Math.min(minTime, created);
            if (row.area_km2 > 0) {
                const day = toDayKey(created);
                const features = areasByDay.get(day) ?? new Map<string, number>();
                features.set(
                    row.feature_id,
                    Math.max(features.get(row.feature_id) ?? 0, row.area_km2),
                );
                areasByDay.set(day, features);
            }
        }
        if (row.removed_at != null) {
            const removed = Date.parse(row.removed_at);
            if (Number.isFinite(removed)) {
                maxTime = Math.max(maxTime, removed);
            }
        }
    }
    if (!Number.isFinite(minTime)) {
        return [];
    }
    if (!Number.isFinite(maxTime)) {
        maxTime = minTime;
    }

    const firstDay = dayStartOf(minTime);
    const lastDay = dayStartOf(maxTime);
    const days: string[] = [];
    for (let time = firstDay; time <= lastDay; time += DAY_MS) {
        days.push(new Date(time).toISOString());
    }

    const raw = days.map((day) => {
        const features = areasByDay.get(day);
        if (features == null) {
            return 0;
        }
        let total = 0;
        for (const area of features.values()) {
            total += area;
        }
        return total;
    });

    const halfWindow = Math.max(0, Math.floor(smoothingDays / 2));
    return days.map((day, index) => {
        const from = Math.max(0, index - halfWindow);
        const to = Math.min(days.length - 1, index + halfWindow);
        let sum = 0;
        for (let i = from; i <= to; i++) {
            sum += raw[i];
        }
        const count = to - from + 1;
        return {
            at: day,
            areaKm2: Math.round((sum / count) * 100) / 100,
        };
    });
};
