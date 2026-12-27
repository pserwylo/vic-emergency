import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { Gauge, Pause, Play, Repeat } from 'lucide-react';
import { MapView } from '../components/MapView';
import { fetchFire, fetchFireGeojson, fetchFireMembers } from '../lib/api';
import type { FireDetail, FireMember } from '../lib/api';
import type { BBox } from '../lib/url';
import { parseShareState, serializeShareState } from '../lib/url';
import { MIN_SPAN, SPEEDS, clamp, formatFull } from '../lib/time';

const noop = () => undefined;

/** Red edge marks the active fire edge; translucent black is the burnt (blacked-out) area. */
const BURN_STYLE = {
    color: '#e02020',
    weight: 2,
    fillColor: '#000000',
    fillOpacity: 0.3,
};

type FireProperties = { featureId?: string; changedAt?: string };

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
    for (const feature of collection.features) {
        const geometry = feature.geometry as { coordinates?: unknown } | null;
        if (geometry?.coordinates != null) {
            walk(geometry.coordinates);
        }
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
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                const sorted = [...memberRows].sort(
                    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
                );
                setFire(detail);
                setCollection(geojson);
                setMembers(sorted);
                const first = sorted.length > 0 ? Date.parse(sorted[0].created_at) : 0;
                const last =
                    sorted.length > 0 ? Date.parse(sorted[sorted.length - 1].created_at) : 0;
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

    const times = useMemo(() => members.map((m) => Date.parse(m.created_at)), [members]);
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? 0;
    const span = Math.max(last - first, MIN_SPAN);

    const bounds = useMemo(
        () => (collection == null ? null : computeBounds(collection)),
        [collection],
    );

    // The snapshot shown is the latest one at or before the time cursor.
    const currentMember = useMemo(() => {
        if (cursor == null || members.length === 0) {
            return null;
        }
        let best: FireMember | null = null;
        for (const member of members) {
            if (Date.parse(member.created_at) <= cursor) {
                best = member;
            } else {
                break;
            }
        }
        return best ?? members[0];
    }, [members, cursor]);

    const currentFeature = useMemo<Feature<Geometry, FireProperties> | null>(() => {
        if (collection == null || currentMember == null) {
            return null;
        }
        const feature = collection.features.find(
            (candidate) =>
                (candidate.properties as FireProperties | null)?.featureId ===
                currentMember.feature_id,
        );
        return (feature as Feature<Geometry, FireProperties> | undefined) ?? null;
    }, [collection, currentMember]);

    const singleCollection = useMemo<FeatureCollection>(
        () => ({
            type: 'FeatureCollection',
            features: currentFeature == null ? [] : [currentFeature],
        }),
        [currentFeature],
    );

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
    const step = Math.max(1, Math.round(span / 2000));

    return (
        <div className="fire-page">
            <header className="fire-page__header">
                <div>
                    <h1 className="fire-page__title">{displayName}</h1>
                    <p className="fire-page__meta">
                        <span className={`tier tier--${fire.significance}`}>
                            {fire.significance}
                        </span>
                        {` ${Math.round(fire.peak_area_km2).toLocaleString()} km² · `}
                        {`${Math.round(fire.span_days)} days`}
                        {fire.official_name != null ? ` · official: ${fire.official_name}` : ''}
                    </p>
                </div>
                <div className="fire-page__actions">
                    <Link className="fire-page__link" to={`/editorial/fires/${fire.slug}`}>
                        Open in editorial
                    </Link>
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
                        collection={singleCollection}
                        highlights={null}
                        selectedTime={cursor}
                        initialBounds={bounds}
                        onBoundsChange={noop}
                        featureStyle={BURN_STYLE}
                    />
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

                    <div className="fire-page__track">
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
                            value={cursor}
                            onChange={(event) => {
                                setPlaying(false);
                                setCursor(Number(event.target.value));
                            }}
                        />
                        <span className="fire-page__readout">{formatFull(cursor)}</span>
                    </div>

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
