export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Play advances the cursor by map-time per one second of real time. */
export type Speed = { label: string; msPerSecond: number };

export const SPEEDS: Speed[] = [
    { label: '1 hour / sec', msPerSecond: HOUR },
    { label: '6 hours / sec', msPerSecond: 6 * HOUR },
    { label: '1 day / sec', msPerSecond: DAY },
    { label: '3 days / sec', msPerSecond: 3 * DAY },
    { label: '1 week / sec', msPerSecond: 7 * DAY },
];

export const MIN_SPAN = MINUTE;

export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/** Largest time point <= `time` (falls back to the earliest). Assumes ascending order. */
export function resolveTimepoint(sortedAsc: number[], time: number): number {
    let low = 0;
    let high = sortedAsc.length - 1;
    let index = 0;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (sortedAsc[mid] <= time) {
            index = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return sortedAsc[index];
}

/** Time point closest to `time`. Assumes ascending order. */
export function nearestTimepoint(sortedAsc: number[], time: number): number {
    if (sortedAsc.length === 0) {
        return time;
    }
    let low = 0;
    let high = sortedAsc.length - 1;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (sortedAsc[mid] < time) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    const above = sortedAsc[low];
    const below = sortedAsc[low - 1];
    if (below === undefined) {
        return above;
    }
    return time - below <= above - time ? below : above;
}

const fullFormatter = new Intl.DateTimeFormat('en-AU', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
});
const dateFormatter = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' });
const timeFormatter = new Intl.DateTimeFormat('en-AU', {
    timeStyle: 'short',
    hourCycle: 'h23',
});

export const formatFull = (time: number): string => fullFormatter.format(new Date(time));
export const formatDate = (time: number): string => dateFormatter.format(new Date(time));
export const formatTime = (time: number): string => timeFormatter.format(new Date(time));
