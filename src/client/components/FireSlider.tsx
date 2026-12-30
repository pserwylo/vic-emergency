import { MIN_SPAN, formatFull } from '../lib/time';
import { buildActivityPaths } from '../lib/activity';
import type { ActivityPoint } from '../lib/activity';

/**
 * Single-cursor timeline slider: a range input with a tick mark at each timepoint
 * that holds data. Shared by the public fire view and the editorial workbench.
 */
export function FireSlider({
    times,
    value,
    onChange,
    activity,
    showReadout = true,
}: {
    times: number[];
    value: number;
    onChange: (time: number) => void;
    activity: ActivityPoint[];
    showReadout?: boolean;
}) {
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? 0;
    const span = Math.max(last - first, MIN_SPAN);
    const step = Math.max(1, Math.round(span / 2000));
    const activityPaths = buildActivityPaths(activity, first, last, 100, 24);

    return (
        <div className="fire-page__track">
            {activityPaths != null && (
                <svg
                    className="fire-page__sparkline"
                    viewBox="0 0 100 24"
                    preserveAspectRatio="none"
                    aria-hidden
                >
                    <path d={activityPaths.area} fill="#d3432a" fillOpacity={0.16} />
                    <path
                        d={activityPaths.line}
                        fill="none"
                        stroke="#d3432a"
                        strokeWidth={1.2}
                        vectorEffect="non-scaling-stroke"
                    />
                </svg>
            )}
            <div className="fire-page__ticks">
                {times.map((time, index) => (
                    <span
                        key={`${time}-${index}`}
                        className="fire-page__tick"
                        style={{ left: `${((time - first) / span) * 100}%` }}
                    />
                ))}
            </div>
            <input
                type="range"
                className="fire-page__range"
                min={first}
                max={last}
                step={step}
                value={value}
                onChange={(event) => onChange(Number(event.target.value))}
            />
            {showReadout && <span className="fire-page__readout">{formatFull(value)}</span>}
        </div>
    );
}
