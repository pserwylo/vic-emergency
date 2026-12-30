import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gauge, Pause, Play, Repeat, SkipForward } from 'lucide-react';
import { timeDay, timeHour, timeMonth, timeWeek, timeYear } from 'd3-time';
import {
    DAY,
    MIN_SPAN,
    SPEEDS,
    clamp,
    formatDate,
    formatFull,
    formatTime,
    nearestTimepoint,
} from '../lib/time';
import { buildActivityPaths } from '../lib/activity';
import type { ActivityPoint } from '../lib/activity';

const DETAIL_HEIGHT = 96;
const DETAIL_HEIGHT_COMPACT = 88;
const OVERVIEW_HEIGHT = 30;
const OVERVIEW_HEIGHT_COMPACT = 28;
const LABEL_ROW = 16;
const DETAIL_PLOT_TOP = LABEL_ROW + 6;
const COMPACT_QUERY = '(max-width: 640px), (max-height: 500px) and (orientation: landscape)';
const ACTIVITY_COLOUR = '#d3432a';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type AxisKind = 'year' | 'month' | 'week' | 'day' | 'hour';
type Tick = { time: number; x: number; major: boolean; label: string | null };

function axisKind(span: number): AxisKind {
    if (span > 3 * 365 * DAY) return 'year';
    if (span > 90 * DAY) return 'month';
    if (span > 10 * DAY) return 'week';
    if (span > DAY) return 'day';
    return 'hour';
}

function boundaries(kind: AxisKind, start: number, end: number): Date[] {
    const from = new Date(start);
    const to = new Date(end + 1);
    switch (kind) {
        case 'year':
            return timeYear.range(from, to);
        case 'month':
            return timeMonth.range(from, to);
        case 'week':
            return timeWeek.range(from, to);
        case 'day':
            return timeDay.range(from, to);
        case 'hour':
            return timeHour.range(from, to);
    }
}

function formatTick(kind: AxisKind, date: Date): string {
    switch (kind) {
        case 'year':
            return String(date.getFullYear());
        case 'month':
            return date.getMonth() === 0 ? String(date.getFullYear()) : MONTHS[date.getMonth()];
        case 'week':
        case 'day':
            return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
        case 'hour':
            return `${String(date.getHours()).padStart(2, '0')}:00`;
    }
}

function useElementWidth() {
    const ref = useRef<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(0);

    useEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        setWidth(el.getBoundingClientRect().width);
        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
                setWidth(entry.contentRect.width);
            }
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return [ref, width] as const;
}

function useMediaQuery(query: string) {
    const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

    useEffect(() => {
        const media = window.matchMedia(query);
        const onChange = () => setMatches(media.matches);
        onChange();
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, [query]);

    return matches;
}

type TimelineProps = {
    timepoints: number[];
    activity: ActivityPoint[];
    selectedTime: number;
    viewRange: [number, number];
    playing: boolean;
    loop: boolean;
    speedIndex: number;
    onSelectTime: (time: number) => void;
    onChangeViewRange: (range: [number, number]) => void;
    onTogglePlay: () => void;
    onToggleLoop: () => void;
    onSpeedChange: (index: number) => void;
    onResetZoom: () => void;
};

export function Timeline({
    timepoints,
    activity,
    selectedTime,
    viewRange,
    playing,
    loop,
    speedIndex,
    onSelectTime,
    onChangeViewRange,
    onTogglePlay,
    onToggleLoop,
    onSpeedChange,
    onResetZoom,
}: TimelineProps) {
    const [containerRef, width] = useElementWidth();
    const compact = useMediaQuery(COMPACT_QUERY);
    const detailHeight = compact ? DETAIL_HEIGHT_COMPACT : DETAIL_HEIGHT;
    const overviewHeight = compact ? OVERVIEW_HEIGHT_COMPACT : OVERVIEW_HEIGHT;
    const detailPlotHeight = detailHeight - DETAIL_PLOT_TOP - 2;
    const overviewPlotHeight = overviewHeight - 16;
    const detailRef = useRef<SVGSVGElement | null>(null);
    const detailDrag = useRef<{
        startX: number;
        startView: [number, number];
        moved: boolean;
    } | null>(null);
    const overviewDrag = useRef<{ startX: number; startTime: number; moved: boolean } | null>(null);

    const fullStart = timepoints[0];
    const fullEnd = timepoints[timepoints.length - 1];
    const fullSpan = Math.max(fullEnd - fullStart, MIN_SPAN);
    const [viewStart, viewEnd] = viewRange;
    const viewSpan = Math.max(viewEnd - viewStart, MIN_SPAN);
    const zoomed = viewStart !== fullStart || viewEnd !== fullEnd;

    const detailX = useCallback(
        (time: number) => ((time - viewStart) / viewSpan) * width,
        [viewStart, viewSpan, width],
    );
    const detailInvert = useCallback(
        (px: number) => viewStart + (px / width) * viewSpan,
        [viewStart, viewSpan, width],
    );
    const overviewX = useCallback(
        (time: number) => ((time - fullStart) / fullSpan) * width,
        [fullStart, fullSpan, width],
    );
    const overviewInvert = useCallback(
        (px: number) => fullStart + (px / width) * fullSpan,
        [fullStart, fullSpan, width],
    );

    const detailTicks = useMemo<Tick[]>(() => {
        if (width === 0) {
            return [];
        }
        const kind = axisKind(viewSpan);
        const dates = boundaries(kind, viewStart, viewEnd);
        const positions = dates.map((d) => detailX(d.getTime()));
        const spacing =
            positions.length > 1 ? Math.abs(positions[1] - positions[0]) : Math.max(width, 1);
        const step = Math.max(1, Math.ceil(64 / Math.max(spacing, 1)));
        return dates.map((d, index) => {
            const major = index % step === 0;
            return {
                time: d.getTime(),
                x: positions[index],
                major,
                label: major ? formatTick(kind, d) : null,
            };
        });
    }, [width, viewSpan, viewStart, viewEnd, detailX]);

    const overviewTicks = useMemo(() => {
        if (width === 0) {
            return [];
        }
        const kind = axisKind(fullSpan);
        const dates = boundaries(kind, fullStart, fullEnd);
        const positions = dates.map((d) => overviewX(d.getTime()));
        const spacing = positions.length > 1 ? Math.abs(positions[1] - positions[0]) : width;
        const step = Math.max(1, Math.ceil(72 / Math.max(spacing, 1)));
        return dates.map((d, index) => ({
            time: d.getTime(),
            x: positions[index],
            major: index % step === 0,
            label: index % step === 0 ? formatTick(kind, d) : null,
        }));
    }, [width, fullSpan, fullStart, fullEnd, overviewX]);

    const visibleTimepoints = useMemo(
        () => timepoints.filter((t) => t >= viewStart && t <= viewEnd),
        [timepoints, viewStart, viewEnd],
    );

    const detailActivity = useMemo(
        () => buildActivityPaths(activity, viewStart, viewEnd, width, detailPlotHeight, false),
        [activity, viewStart, viewEnd, width, detailPlotHeight],
    );
    const overviewActivity = useMemo(
        () => buildActivityPaths(activity, fullStart, fullEnd, width, overviewPlotHeight, false),
        [activity, fullStart, fullEnd, width, overviewPlotHeight],
    );

    const updateViewAround = useCallback(
        (anchor: number, newSpan: number) => {
            newSpan = clamp(newSpan, MIN_SPAN, fullSpan);
            const fraction = viewSpan <= 0 ? 0.5 : (anchor - viewStart) / viewSpan;
            let start = anchor - fraction * newSpan;
            let end = start + newSpan;
            if (start < fullStart) {
                start = fullStart;
                end = start + newSpan;
            }
            if (end > fullEnd) {
                end = fullEnd;
                start = end - newSpan;
            }
            onChangeViewRange([clamp(start, fullStart, fullEnd), clamp(end, fullStart, fullEnd)]);
        },
        [viewSpan, viewStart, fullSpan, fullStart, fullEnd, onChangeViewRange],
    );

    useEffect(() => {
        const el = detailRef.current;
        if (el == null) {
            return;
        }
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            const anchor = detailInvert(event.clientX - rect.left);
            const factor = event.deltaY > 0 ? 1.2 : 1 / 1.2;
            updateViewAround(anchor, viewSpan * factor);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [detailInvert, viewSpan, updateViewAround]);

    const relativeX = (element: Element, clientX: number) =>
        clientX - element.getBoundingClientRect().left;

    const onDetailPointerDown = (event: React.PointerEvent<SVGRectElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        detailDrag.current = { startX: event.clientX, startView: viewRange, moved: false };
    };

    const onDetailPointerMove = (event: React.PointerEvent<SVGRectElement>) => {
        const drag = detailDrag.current;
        if (drag == null) {
            return;
        }
        const dx = event.clientX - drag.startX;
        if (Math.abs(dx) > 3) {
            drag.moved = true;
        }
        if (!drag.moved) {
            return;
        }
        const shift = -(dx / Math.max(width, 1)) * viewSpan;
        let start = drag.startView[0] + shift;
        let end = drag.startView[1] + shift;
        if (start < fullStart) {
            end += fullStart - start;
            start = fullStart;
        }
        if (end > fullEnd) {
            start -= end - fullEnd;
            end = fullEnd;
        }
        onChangeViewRange([clamp(start, fullStart, fullEnd), clamp(end, fullStart, fullEnd)]);
    };

    const onDetailPointerUp = (event: React.PointerEvent<SVGRectElement>) => {
        const drag = detailDrag.current;
        detailDrag.current = null;
        if (drag == null || drag.moved) {
            return;
        }
        const time = detailInvert(relativeX(event.currentTarget, event.clientX));
        onSelectTime(nearestTimepoint(timepoints, time));
    };

    const onOverviewPointerDown = (event: React.PointerEvent<SVGRectElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        overviewDrag.current = {
            startX: event.clientX,
            startTime: overviewInvert(relativeX(event.currentTarget, event.clientX)),
            moved: false,
        };
    };

    const onOverviewPointerMove = (event: React.PointerEvent<SVGRectElement>) => {
        const drag = overviewDrag.current;
        if (drag == null) {
            return;
        }
        const dx = event.clientX - drag.startX;
        if (Math.abs(dx) < 3) {
            return;
        }
        drag.moved = true;
        const time = overviewInvert(relativeX(event.currentTarget, event.clientX));
        const start = Math.min(drag.startTime, time);
        const end = Math.max(drag.startTime, time);
        onChangeViewRange([clamp(start, fullStart, fullEnd), clamp(end, fullStart, fullEnd)]);
    };

    const onOverviewPointerUp = (event: React.PointerEvent<SVGRectElement>) => {
        const drag = overviewDrag.current;
        overviewDrag.current = null;
        if (drag == null || drag.moved) {
            return;
        }
        const time = overviewInvert(relativeX(event.currentTarget, event.clientX));
        onSelectTime(nearestTimepoint(timepoints, time));
    };

    const playheadX = detailX(selectedTime);
    const playheadVisible = selectedTime >= viewStart && selectedTime <= viewEnd;
    const windowX = overviewX(viewStart);
    const windowWidth = Math.max(overviewX(viewEnd) - windowX, 1);
    const labelAnchor = playheadX > width - 96 ? 'end' : 'start';
    const labelX = labelAnchor === 'end' ? playheadX - 6 : playheadX + 6;

    return (
        <div className="timeline">
            <div className="timeline__controls">
                <button
                    type="button"
                    className="timeline__button timeline__button--icon"
                    onClick={onTogglePlay}
                    aria-label={playing ? 'Pause' : 'Play'}
                    title={playing ? 'Pause (space)' : 'Play (space)'}
                >
                    {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
                </button>
                <button
                    type="button"
                    className={`timeline__button timeline__button--icon${loop ? ' timeline__button--active' : ''}`}
                    onClick={onToggleLoop}
                    aria-pressed={loop}
                    aria-label="Loop within the zoomed range"
                    title="Loop within the zoomed range"
                >
                    <Repeat size={16} aria-hidden />
                </button>
                <button
                    type="button"
                    className="timeline__button timeline__button--icon"
                    onClick={() => onSelectTime(fullEnd)}
                    aria-label="Jump to latest"
                    title="Jump to latest"
                >
                    <SkipForward size={16} aria-hidden />
                </button>
                <label className="timeline__speed">
                    <Gauge size={16} aria-hidden />
                    <select
                        value={speedIndex}
                        onChange={(event) => onSpeedChange(Number(event.target.value))}
                        aria-label="Playback speed"
                    >
                        {SPEEDS.map((speed, index) => (
                            <option key={speed.label} value={index}>
                                {speed.label}
                            </option>
                        ))}
                    </select>
                </label>
                <span className="timeline__readout">{formatFull(selectedTime)}</span>
            </div>

            <div className="timeline__track" ref={containerRef}>
                <svg
                    className="timeline__detail"
                    ref={detailRef}
                    width={width}
                    height={detailHeight}
                    style={{ touchAction: 'none' }}
                >
                    <rect x={0} y={0} width={width} height={detailHeight} fill="#ffffff" />
                    {detailActivity != null && (
                        <g transform={`translate(0, ${DETAIL_PLOT_TOP})`}>
                            <path
                                d={detailActivity.area}
                                fill={ACTIVITY_COLOUR}
                                fillOpacity={0.18}
                            />
                            <path
                                d={detailActivity.line}
                                fill="none"
                                stroke={ACTIVITY_COLOUR}
                                strokeWidth={1.5}
                            />
                        </g>
                    )}
                    {detailTicks.map((tick) => (
                        <line
                            key={tick.time}
                            x1={tick.x}
                            x2={tick.x}
                            y1={LABEL_ROW}
                            y2={detailHeight}
                            stroke={tick.major ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.08)'}
                        />
                    ))}
                    {detailTicks.map(
                        (tick) =>
                            tick.label != null && (
                                <text
                                    key={`label-${tick.time}`}
                                    x={tick.x + 4}
                                    y={LABEL_ROW - 4}
                                    fontSize={10}
                                    fill="#5b5b5b"
                                >
                                    {tick.label}
                                </text>
                            ),
                    )}
                    {visibleTimepoints.map((time) => (
                        <line
                            key={time}
                            x1={detailX(time)}
                            x2={detailX(time)}
                            y1={detailHeight}
                            y2={detailHeight - (detailActivity != null ? 8 : 46)}
                            stroke={ACTIVITY_COLOUR}
                            strokeOpacity={detailActivity != null ? 0.25 : 0.55}
                        />
                    ))}
                    {playheadVisible && (
                        <g>
                            <line
                                x1={playheadX}
                                x2={playheadX}
                                y1={0}
                                y2={detailHeight}
                                stroke="#c0392b"
                                strokeWidth={2}
                            />
                            <circle cx={playheadX} cy={8} r={5} fill="#c0392b" />
                            <text
                                x={labelX}
                                y={12}
                                fontSize={11}
                                fontWeight={600}
                                fill="#c0392b"
                                textAnchor={labelAnchor}
                            >
                                {formatTime(selectedTime)}
                            </text>
                        </g>
                    )}
                    <rect
                        x={0}
                        y={0}
                        width={width}
                        height={detailHeight}
                        fill="transparent"
                        style={{ cursor: 'grab' }}
                        onPointerDown={onDetailPointerDown}
                        onPointerMove={onDetailPointerMove}
                        onPointerUp={onDetailPointerUp}
                    />
                </svg>

                <svg
                    className="timeline__overview"
                    width={width}
                    height={overviewHeight}
                    style={{ touchAction: 'none' }}
                >
                    <rect x={0} y={0} width={width} height={overviewHeight} fill="#fafafa" />
                    <rect
                        x={0}
                        y={0}
                        width={width}
                        height={overviewHeight}
                        fill={ACTIVITY_COLOUR}
                        fillOpacity={0.06}
                    />
                    {overviewActivity != null && (
                        <g>
                            <path
                                d={overviewActivity.area}
                                fill={ACTIVITY_COLOUR}
                                fillOpacity={0.16}
                            />
                            <path
                                d={overviewActivity.line}
                                fill="none"
                                stroke={ACTIVITY_COLOUR}
                                strokeWidth={1.5}
                            />
                        </g>
                    )}
                    {overviewTicks.map((tick) => (
                        <line
                            key={tick.time}
                            x1={tick.x}
                            x2={tick.x}
                            y1={tick.major ? 0 : 8}
                            y2={overviewHeight}
                            stroke={tick.major ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.07)'}
                        />
                    ))}
                    {timepoints.map((time) => (
                        <line
                            key={time}
                            x1={overviewX(time)}
                            x2={overviewX(time)}
                            y1={overviewHeight}
                            y2={overviewHeight - (overviewActivity != null ? 6 : 22)}
                            stroke={ACTIVITY_COLOUR}
                            strokeOpacity={overviewActivity != null ? 0.22 : 0.5}
                        />
                    ))}
                    {overviewTicks.map(
                        (tick) =>
                            tick.label != null && (
                                <text
                                    key={`label-${tick.time}`}
                                    x={tick.x + 3}
                                    y={overviewHeight - 4}
                                    fontSize={9}
                                    fill="#5b5b5b"
                                >
                                    {tick.label}
                                </text>
                            ),
                    )}
                    <rect
                        x={windowX}
                        y={0}
                        width={windowWidth}
                        height={overviewHeight}
                        fill="#1f6feb"
                        fillOpacity={0.15}
                        stroke="#1f6feb"
                        strokeWidth={1}
                    />
                    <line
                        x1={overviewX(selectedTime)}
                        x2={overviewX(selectedTime)}
                        y1={0}
                        y2={overviewHeight}
                        stroke="#c0392b"
                        strokeWidth={1.5}
                    />
                    <rect
                        x={0}
                        y={0}
                        width={width}
                        height={overviewHeight}
                        fill="transparent"
                        style={{ cursor: 'crosshair' }}
                        onPointerDown={onOverviewPointerDown}
                        onPointerMove={onOverviewPointerMove}
                        onPointerUp={onOverviewPointerUp}
                        onDoubleClick={onResetZoom}
                    />
                </svg>
            </div>

            <div className="timeline__footer">
                <p className="timeline__range">
                    {zoomed
                        ? `${formatFull(viewStart)} – ${formatFull(viewEnd)}`
                        : `${formatDate(fullStart)} – ${formatDate(fullEnd)}`}
                </p>
                {zoomed ? (
                    <button type="button" className="timeline__reset" onClick={onResetZoom}>
                        Reset zoom
                    </button>
                ) : (
                    <span className="timeline__hint">Drag to zoom</span>
                )}
            </div>
        </div>
    );
}
