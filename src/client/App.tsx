import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import { MapView } from './components/MapView';
import { Timeline } from './components/Timeline';
import { fetchChanges, fetchFeatureCollection, fetchTimepoints } from './lib/api';
import { SPEEDS, resolveTimepoint } from './lib/time';

export function App() {
    const [timepoints, setTimepoints] = useState<number[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selectedTime, setSelectedTime] = useState<number | null>(null);
    const [viewRange, setViewRange] = useState<[number, number] | null>(null);
    const [playing, setPlaying] = useState(false);
    const [speedIndex, setSpeedIndex] = useState(0);
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [focus, setFocus] = useState<{ timepoint: number; requestId: number } | null>(null);
    const [highlights, setHighlights] = useState<FeatureCollection | null>(null);

    const selectedTimeRef = useRef<number | null>(selectedTime);
    useEffect(() => {
        selectedTimeRef.current = selectedTime;
    }, [selectedTime]);

    useEffect(() => {
        fetchTimepoints()
            .then((points) => {
                if (points.length === 0) {
                    throw new Error('No time points available');
                }
                setTimepoints(points);
                setSelectedTime(points[points.length - 1]);
                setViewRange([points[0], points[points.length - 1]]);
            })
            .catch((e: unknown) => {
                setError(e instanceof Error ? e.message : String(e));
            });
    }, []);

    const activeTimepoint = useMemo(
        () =>
            timepoints && selectedTime != null ? resolveTimepoint(timepoints, selectedTime) : null,
        [timepoints, selectedTime],
    );

    useEffect(() => {
        if (activeTimepoint == null) {
            return;
        }
        let cancelled = false;
        fetchFeatureCollection(activeTimepoint)
            .then((features) => {
                if (!cancelled) {
                    setCollection(features);
                }
            })
            .catch(() => {
                /* transient fetch errors are ignored */
            });
        return () => {
            cancelled = true;
        };
    }, [activeTimepoint]);

    useEffect(() => {
        if (focus == null) {
            return;
        }
        let cancelled = false;
        fetchChanges(focus.timepoint)
            .then((changed) => {
                if (!cancelled) {
                    setHighlights(changed);
                }
            })
            .catch(() => {
                /* transient fetch errors are ignored */
            });
        return () => {
            cancelled = true;
        };
    }, [focus]);

    useEffect(() => {
        if (focus == null || activeTimepoint == null) {
            return;
        }
        if (focus.timepoint !== activeTimepoint) {
            setFocus(null);
            setHighlights(null);
        }
    }, [activeTimepoint, focus]);

    useEffect(() => {
        if (!playing || timepoints == null) {
            return;
        }
        const last = timepoints[timepoints.length - 1];
        const msPerSecond = SPEEDS[speedIndex].msPerSecond;
        let frame = 0;
        let previous = performance.now();

        const step = (now: number) => {
            const dt = now - previous;
            previous = now;
            const current = selectedTimeRef.current;
            if (current == null) {
                frame = requestAnimationFrame(step);
                return;
            }
            const next = current + msPerSecond * (dt / 1000);
            if (next >= last) {
                selectedTimeRef.current = last;
                setSelectedTime(last);
                setPlaying(false);
                return;
            }
            selectedTimeRef.current = next;
            setSelectedTime(next);
            frame = requestAnimationFrame(step);
        };

        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [playing, speedIndex, timepoints]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== 'Space') {
                return;
            }
            const target = event.target;
            if (
                target instanceof HTMLElement &&
                (target.closest('button, input, select, textarea') != null ||
                    target.isContentEditable)
            ) {
                return;
            }
            event.preventDefault();
            setPlaying((previous) => !previous);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const handleSelectTime = useCallback(
        (time: number) => {
            setPlaying(false);
            setSelectedTime(time);
            if (timepoints == null) {
                return;
            }
            const timepoint = resolveTimepoint(timepoints, time);
            setFocus((previous) => ({
                timepoint,
                requestId: (previous?.requestId ?? 0) + 1,
            }));
        },
        [timepoints],
    );

    const handleChangeViewRange = useCallback((range: [number, number]) => {
        setViewRange(range);
    }, []);

    const handleResetZoom = useCallback(() => {
        if (timepoints == null) {
            return;
        }
        setViewRange([timepoints[0], timepoints[timepoints.length - 1]]);
    }, [timepoints]);

    if (error) {
        return <div className="app-message app-message--error">Could not load data: {error}</div>;
    }

    if (timepoints == null || selectedTime == null || viewRange == null) {
        return <div className="app-message">Loading…</div>;
    }

    return (
        <div className="app">
            <MapView collection={collection} highlights={highlights} selectedTime={selectedTime} />
            <Timeline
                timepoints={timepoints}
                selectedTime={selectedTime}
                viewRange={viewRange}
                playing={playing}
                speedIndex={speedIndex}
                onSelectTime={handleSelectTime}
                onChangeViewRange={handleChangeViewRange}
                onTogglePlay={() => setPlaying((p) => !p)}
                onSpeedChange={setSpeedIndex}
                onResetZoom={handleResetZoom}
            />
        </div>
    );
}
