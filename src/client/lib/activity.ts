export type ActivityPoint = { time: number; areaKm2: number };

export type ActivityPaths = {
    area: string;
    line: string;
    maxAreaKm2: number;
};

const findLastIndexAtOrBefore = (points: ActivityPoint[], time: number): number => {
    let low = 0;
    let high = points.length - 1;
    let index = -1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (points[mid].time <= time) {
            index = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return index;
};

const format = (value: number): string => value.toFixed(2);

/**
 * Step-after area and line path for a step series, clipped to [start, end].
 * Returns null when there is no positive activity to draw.
 */
export const buildActivityPaths = (
    points: ActivityPoint[],
    start: number,
    end: number,
    width: number,
    height: number,
    step = true,
): ActivityPaths | null => {
    if (points.length === 0 || width <= 0 || height <= 0) {
        return null;
    }
    const safeEnd = end > start ? end : start + 1;
    const xOf = (time: number) => ((time - start) / (safeEnd - start)) * width;

    const currentIndex = findLastIndexAtOrBefore(points, start);
    let currentArea = currentIndex >= 0 ? points[currentIndex].areaKm2 : 0;
    const steps: { time: number; areaKm2: number }[] = [];
    let maxAreaKm2 = currentArea;

    for (let index = currentIndex + 1; index < points.length; index++) {
        const point = points[index];
        if (point.time > safeEnd) {
            break;
        }
        steps.push(point);
        maxAreaKm2 = Math.max(maxAreaKm2, point.areaKm2);
    }

    if (maxAreaKm2 <= 0) {
        return null;
    }

    const yOf = (area: number) => height - (area / maxAreaKm2) * height;
    let line = `M ${format(xOf(start))} ${format(yOf(currentArea))}`;
    for (const point of steps) {
        const x = format(xOf(point.time));
        if (step) {
            line += ` L ${x} ${format(yOf(currentArea))} L ${x} ${format(yOf(point.areaKm2))}`;
        } else {
            line += ` L ${x} ${format(yOf(point.areaKm2))}`;
        }
        currentArea = point.areaKm2;
    }
    line += ` L ${format(xOf(safeEnd))} ${format(yOf(currentArea))}`;
    const area = `${line} L ${format(xOf(safeEnd))} ${format(height)} L ${format(xOf(start))} ${format(height)} Z`;
    return { area, line, maxAreaKm2 };
};
