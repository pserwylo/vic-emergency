import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FeatureCollection, Geometry } from 'geojson';
import { Gauge, Pause, Play, Repeat } from 'lucide-react';
import { FireSlider } from '../components/FireSlider';
import { MapView } from '../components/MapView';
import { TimeCard } from '../components/TimeCard';
import { useFireSnapshot } from '../components/useFireSnapshot';
import { useWeather } from '../components/useWeather';
import { fetchFire, fetchFireGeojson, fetchFireMembers, fetchMe } from '../lib/api';
import { memberAuthoredAt } from '../lib/api';
import type { FireDetail, FireMember } from '../lib/api';
import type { BBox } from '../lib/url';
import { parseShareState, serializeShareState } from '../lib/url';
import { MIN_SPAN, SPEEDS, clamp } from '../lib/time';
import { formatHectares } from '../lib/area';

const noop = () => undefined;

const computeBounds = (collection: FeatureCollection): BBox | null => {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    const walk = (value: unknown): void => {
        if (!Array.isArray(value)) {
            return;
        }
        if (typeof value[0] === 'number' && typeof value[1] === 'number') {
            minLng = Math.min(minLng, value[0]);
            maxLng = Math.max(maxLng, value[0]);
            minLat = Math.min(minLat, value[1]);
            maxLat = Math.max(maxLat, value[1]);
            return;
        }
        value.forEach(walk);
    };
    const walkGeometry = (geometry: Geometry | null | undefined): void => {
        if (geometry == null) {
            return;
        }
        if (geometry.type === 'GeometryCollection') {
            geometry.geometries.forEach(walkGeometry);
            return;
        }
        walk((geometry as { coordinates?: unknown }).coordinates);
    };
    for (const feature of collection.features) {
        walkGeometry(feature.geometry);
    }
    if (!Number.isFinite(minLng)) {
        return null;
    }
    return [minLng, minLat, maxLng, maxLat];
};

export function FirePage() {
    const { slug = '' } = useParams();
    const [initial] = useState(() => parseShareState(window.location.search));
    const [fire, setFire] = useState<FireDetail | null>(null);
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [members, setMembers] = useState<FireMember[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [canEdit, setCanEdit] = useState(false);
    const [cursor, setCursor] = useState<number | null>(null);
    const [playing, setPlaying] = useState(() => initial?.playing ?? false);
    const [loop, setLoop] = useState(() => initial?.loop ?? false);
    const [speedIndex, setSpeedIndex] = useState(() => {
        const speed = initial?.speed;
        return speed != null && speed >= 0 && speed < SPEEDS.length ? Math.floor(speed) : 0;
    });

    const cursorRef = useRef(cursor);
    useEffect(() => {
        cursorRef.current = cursor;
    }, [cursor]);

    useEffect(() => {
        fetchMe()
            .then((result) => setCanEdit(result.user != null))
            .catch(() => setCanEdit(false));
    }, []);

    useEffect(() => {
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                const sorted = [...memberRows].sort(
                    (a, b) => Date.parse(memberAuthoredAt(a)) - Date.parse(memberAuthoredAt(b)),
                );
                setFire(detail);
                setCollection(geojson);
                setMembers(sorted);
                const first = sorted.length > 0 ? Date.parse(memberAuthoredAt(sorted[0])) : 0;
                const last =
                    sorted.length > 0 ? Date.parse(memberAuthoredAt(sorted[sorted.length - 1])) : 0;
                const start =
                    initial?.time != null
                        ? clamp(initial.time, first, last)
                        : (initial?.playing ?? false)
                          ? first
                          : last;
                setCursor(start);

                if (initial?.speed == null && sorted.length > 1) {
                    const playbackSpan = Math.max(last - first, MIN_SPAN);
                    let bestIndex = 0;
                    let bestDiff = Infinity;
                    SPEEDS.forEach((speed, index) => {
                        const diff = Math.abs(playbackSpan / speed.msPerSecond - 15);
                        if (diff < bestDiff) {
                            bestDiff = diff;
                            bestIndex = index;
                        }
                    });
                    setSpeedIndex(bestIndex);
                }
            })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [slug, initial]);

    const { times, snapshot, activity } = useFireSnapshot(collection, members, cursor);
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? 0;
    const span = Math.max(last - first, MIN_SPAN);

    const bounds = useMemo(
        () => (collection == null ? null : computeBounds(collection)),
        [collection],
    );

    const centre = useMemo(
        () =>
            bounds != null
                ? { lat: (bounds[1] + bounds[3]) / 2, lng: (bounds[0] + bounds[2]) / 2 }
                : { lat: -37.0, lng: 144.2 },
        [bounds],
    );

    const weather = useWeather(cursor, centre.lat, centre.lng);

    // Playback advances along map-time, not snapshot count. Gaps simply hold the last snapshot.
    useEffect(() => {
        if (!playing || times.length <= 1) {
            return;
        }
        const msPerSecond = SPEEDS[speedIndex].msPerSecond;
        let frame = 0;
        let previous = performance.now();
        const step = (now: number) => {
            const dt = now - previous;
            previous = now;
            const current = cursorRef.current ?? last;
            let next = current + msPerSecond * (dt / 1000);
            if (next >= last) {
                if (loop) {
                    next = first + ((next - last) % span);
                } else {
                    cursorRef.current = last;
                    setCursor(last);
                    setPlaying(false);
                    return;
                }
            }
            cursorRef.current = next;
            setCursor(next);
            frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [playing, loop, speedIndex, times, first, last, span]);

    useEffect(() => {
        const next = serializeShareState({
            bbox: null,
            from: null,
            to: null,
            time: playing ? null : cursor == null ? null : Math.round(cursor),
            speed: speedIndex,
            playing,
            loop,
        });
        window.history.replaceState(null, '', `${window.location.pathname}${next}`);
    }, [playing, loop, speedIndex, cursor]);

    const togglePlay = () => {
        if (!playing && !loop && cursor != null && cursor >= last) {
            cursorRef.current = first;
            setCursor(first);
        }
        setPlaying((previous) => !previous);
    };

    if (error != null) {
        return (
            <div className="app-message app-message--error">
                Could not load fire: {error}. <Link to="/">Back to the map</Link>.
            </div>
        );
    }

    if (fire == null || cursor == null) {
        return <div className="app-message">Loading fire…</div>;
    }

    const displayName = fire.public_name ?? fire.official_name ?? fire.names[0]?.text ?? fire.slug;

    return (
        <div className="fire-page">
            <header className="fire-page__header">
                <div>
                    <h1 className="fire-page__title">{displayName}</h1>
                    <p className="fire-page__meta">
                        <span className={`tier tier--${fire.significance}`}>
                            {fire.significance}
                        </span>
                        {` ${formatHectares(fire.peak_area_km2)} · `}
                        {`${Math.round(fire.span_days)} days`}
                        {fire.official_name != null ? ` · official: ${fire.official_name}` : ''}
                    </p>
                </div>
                <div className="fire-page__actions">
                    {canEdit && (
                        <Link className="fire-page__link" to={`/manage/fires/${fire.slug}`}>
                            Edit fire
                        </Link>
                    )}
                    <button
                        type="button"
                        className="fire-page__link"
                        onClick={() => navigator.clipboard?.writeText(window.location.href)}
                    >
                        Copy link
                    </button>
                </div>
            </header>

            <div className="fire-page__body">
                <div className="fire-page__map">
                    <MapView
                        collection={snapshot}
                        highlights={null}
                        selectedTime={cursor}
                        initialBounds={bounds}
                        onBoundsChange={noop}
                    />
                    <TimeCard time={cursor} lat={centre.lat} lng={centre.lng} weather={weather} />
                </div>

                <aside className="fire-page__side">
                    <div className="fire-page__controls">
                        <button
                            type="button"
                            className="fire-page__control"
                            onClick={togglePlay}
                            aria-label={playing ? 'Pause' : 'Play'}
                            title={playing ? 'Pause' : 'Play'}
                        >
                            {playing ? (
                                <Pause size={16} aria-hidden />
                            ) : (
                                <Play size={16} aria-hidden />
                            )}
                        </button>
                        <button
                            type="button"
                            className={`fire-page__control${loop ? ' fire-page__control--active' : ''}`}
                            onClick={() => setLoop((previous) => !previous)}
                            aria-pressed={loop}
                            aria-label="Loop"
                            title="Loop"
                        >
                            <Repeat size={16} aria-hidden />
                        </button>
                        <label className="fire-page__speed">
                            <Gauge size={16} aria-hidden />
                            <select
                                value={speedIndex}
                                onChange={(event) => setSpeedIndex(Number(event.target.value))}
                                aria-label="Playback speed"
                            >
                                {SPEEDS.map((speed, index) => (
                                    <option key={speed.label} value={index}>
                                        {speed.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    <FireSlider
                        times={times}
                        value={cursor}
                        activity={activity}
                        onChange={(time) => {
                            setPlaying(false);
                            setCursor(time);
                        }}
                    />

                    {fire.names.length > 0 && (
                        <section>
                            <h2>Names seen</h2>
                            <ul className="fire-page__names">
                                {fire.names.map((n) => (
                                    <li key={`${n.text}-${n.source}`}>
                                        {n.text} <em>({n.source})</em>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {fire.press.length > 0 && (
                        <section>
                            <h2>References</h2>
                            <ul className="fire-page__press">
                                {fire.press.slice(0, 8).map((p) => (
                                    <li key={p.url}>
                                        <a href={p.url} target="_blank" rel="noreferrer">
                                            {p.title}
                                        </a>
                                        {p.publisher != null ? ` — ${p.publisher}` : ''}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </aside>
            </div>
        </div>
    );
}
