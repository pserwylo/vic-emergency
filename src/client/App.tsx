import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import { MapView } from './components/MapView';
import { PublicNav } from './components/PublicNav';
import { Timeline } from './components/Timeline';
import { TimeCard } from './components/TimeCard';
import { useWeather } from './components/useWeather';
import { fetchActivity, fetchChanges, fetchFeatureCollection, fetchTimepoints } from './lib/api';
import type { ActivityPoint } from './lib/activity';
import { unionOverlappingFeatures } from './lib/union';
import { MIN_SPAN, SPEEDS, clamp, resolveTimepoint } from './lib/time';
import type { BBox } from './lib/url';
import { parseShareState, serializeShareState } from './lib/url';

export function App() {
    const [initial] = useState(() => parseShareState(window.location.search));
    const [timepoints, setTimepoints] = useState<number[] | null>(null);
    const [activity, setActivity] = useState<ActivityPoint[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [selectedTime, setSelectedTime] = useState<number | null>(null);
    const [viewRange, setViewRange] = useState<[number, number] | null>(null);
    const [playing, setPlaying] = useState(() => initial?.playing ?? false);
    const [loop, setLoop] = useState(() => initial?.loop ?? false);
    const [speedIndex, setSpeedIndex] = useState(() => {
        const speed = initial?.speed;
        return speed != null && speed >= 0 && speed < SPEEDS.length ? Math.floor(speed) : 0;
    });
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [focus, setFocus] = useState<{ timepoint: number; requestId: number } | null>(null);
    const [highlights, setHighlights] = useState<FeatureCollection | null>(null);
    const [bounds, setBounds] = useState<BBox | null>(() => initial?.bbox ?? null);
    const lastUrlRef = useRef<string | null>(null);

    // The map centre drives both the sun/moon arc and the nearest weather station.
    const centre = useMemo(
        () =>
            bounds != null
                ? { lat: (bounds[1] + bounds[3]) / 2, lng: (bounds[0] + bounds[2]) / 2 }
                : { lat: -37.0, lng: 144.2 },
        [bounds],
    );

    const selectedTimeRef = useRef<number | null>(selectedTime);
    useEffect(() => {
        selectedTimeRef.current = selectedTime;
    }, [selectedTime]);

    useEffect(() => {
        fetchActivity()
            .then(setActivity)
            .catch(() => setActivity([]));
    }, []);

    useEffect(() => {
        fetchTimepoints()
            .then((points) => {
                if (points.length === 0) {
                    throw new Error('No time points available');
                }
                const first = points[0];
                const last = points[points.length - 1];
                const from = initial?.from != null ? clamp(initial.from, first, last) : first;
                const to = initial?.to != null ? clamp(initial.to, first, last) : last;

                setTimepoints(points);
                setViewRange([Math.min(from, to), Math.max(from, to)]);
                const start =
                    initial?.time != null
                        ? clamp(initial.time, first, last)
                        : initial?.playing
                          ? from
                          : last;
                setSelectedTime(start);
            })
            .catch((e: unknown) => {
                setError(e instanceof Error ? e.message : String(e));
            });
    }, [initial]);

    const activeTimepoint = useMemo(
        () =>
            timepoints && selectedTime != null ? resolveTimepoint(timepoints, selectedTime) : null,
        [timepoints, selectedTime],
    );

    const weather = useWeather(activeTimepoint, centre.lat, centre.lng);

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
        if (!playing || timepoints == null || viewRange == null) {
            return;
        }
        const last = timepoints[timepoints.length - 1];
        const [loopStart, loopEnd] = viewRange;
        const loopSpan = Math.max(loopEnd - loopStart, MIN_SPAN);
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
            if (loop) {
                const advanced = current < loopStart || current >= loopEnd ? loopStart : next;
                const value =
                    advanced >= loopEnd ? loopStart + ((advanced - loopEnd) % loopSpan) : advanced;
                selectedTimeRef.current = value;
                setSelectedTime(value);
                frame = requestAnimationFrame(step);
                return;
            }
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
    }, [playing, speedIndex, timepoints, loop, viewRange]);

    useEffect(() => {
        if (timepoints == null || viewRange == null) {
            return;
        }
        const next = serializeShareState({
            bbox: bounds,
            from: viewRange[0],
            to: viewRange[1],
            time: playing ? null : selectedTime,
            speed: speedIndex,
            playing,
            loop,
        });
        const url = `${window.location.pathname}${next}`;
        if (url !== lastUrlRef.current) {
            lastUrlRef.current = url;
            window.history.replaceState(null, '', url);
        }
    }, [timepoints, viewRange, bounds, playing, selectedTime, speedIndex, loop]);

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

    const handleToggleLoop = useCallback(() => {
        setLoop((previous) => !previous);
    }, []);

    const handleBoundsChange = useCallback((next: BBox) => {
        setBounds(next);
    }, []);

    // Merge overlapping same-time geometries so the translucent black fill does not stack.
    const renderCollection = useMemo(
        () => (collection == null ? null : unionOverlappingFeatures(collection)),
        [collection],
    );

    if (error) {
        return <div className="app-message app-message--error">Could not load data: {error}</div>;
    }

    if (timepoints == null || selectedTime == null || viewRange == null) {
        return <div className="app-message">Loading…</div>;
    }

    return (
        <div className="app">
            <PublicNav />
            <div className="app__map">
                <MapView
                    collection={renderCollection}
                    highlights={highlights}
                    selectedTime={selectedTime}
                    initialBounds={initial?.bbox ?? null}
                    onBoundsChange={handleBoundsChange}
                />
                <TimeCard time={selectedTime} lat={centre.lat} lng={centre.lng} weather={weather} />
            </div>
            <Timeline
                timepoints={timepoints}
                activity={activity}
                selectedTime={selectedTime}
                viewRange={viewRange}
                playing={playing}
                loop={loop}
                speedIndex={speedIndex}
                onSelectTime={handleSelectTime}
                onChangeViewRange={handleChangeViewRange}
                onTogglePlay={() => setPlaying((p) => !p)}
                onToggleLoop={handleToggleLoop}
                onSpeedChange={setSpeedIndex}
                onResetZoom={handleResetZoom}
            />
        </div>
    );
}
