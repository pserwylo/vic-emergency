import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { Pause, Play, Repeat } from 'lucide-react';
import { MapView } from '../components/MapView';
import { fetchFire, fetchFireGeojson, fetchFireMembers } from '../lib/api';
import type { FireDetail, FireMember } from '../lib/api';
import type { BBox } from '../lib/url';
import { parseShareState, serializeShareState } from '../lib/url';
import { formatDate } from '../lib/time';

const noop = () => undefined;

/** Red edge marks the active fire edge; translucent black is the burnt (blacked-out) area. */
const BURN_STYLE = {
    color: '#e02020',
    weight: 2,
    fillColor: '#000000',
    fillOpacity: 0.3,
};

const STEP_MS = 600;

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
    const [index, setIndex] = useState(0);
    const [playing, setPlaying] = useState(() => initial?.playing ?? false);
    const [loop, setLoop] = useState(() => initial?.loop ?? false);

    useEffect(() => {
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                setFire(detail);
                setCollection(geojson);
                setMembers(memberRows);
                setIndex((initial?.playing ?? false) ? 0 : Math.max(0, memberRows.length - 1));
            })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [slug, initial]);

    const times = useMemo(
        () => members.map((m) => Date.parse(m.created_at)).sort((a, b) => a - b),
        [members],
    );
    const selectedTime = times[index] ?? 0;

    const bounds = useMemo(
        () => (collection == null ? null : computeBounds(collection)),
        [collection],
    );

    // One snippet at a time: the current snapshot only, no layering.
    const currentFeature = useMemo<Feature<Geometry, FireProperties> | null>(() => {
        if (collection == null) {
            return null;
        }
        const member = members[index];
        if (member == null) {
            return null;
        }
        const feature = collection.features.find(
            (candidate) =>
                (candidate.properties as FireProperties | null)?.featureId === member.feature_id,
        );
        return (feature as Feature<Geometry, FireProperties> | undefined) ?? null;
    }, [collection, members, index]);

    const singleCollection = useMemo<FeatureCollection>(
        () => ({
            type: 'FeatureCollection',
            features: currentFeature == null ? [] : [currentFeature],
        }),
        [currentFeature],
    );

    // Advance one snapshot per tick; stop at the end unless looping.
    useEffect(() => {
        if (!playing || times.length <= 1) {
            return;
        }
        const id = window.setInterval(() => {
            setIndex((previous) => {
                const next = previous + 1;
                if (next < times.length) {
                    return next;
                }
                return loop ? 0 : previous;
            });
        }, STEP_MS);
        return () => window.clearInterval(id);
    }, [playing, loop, times.length]);

    useEffect(() => {
        if (playing && !loop && times.length > 1 && index >= times.length - 1) {
            setPlaying(false);
        }
    }, [playing, loop, index, times.length]);

    useEffect(() => {
        const next = serializeShareState({
            bbox: null,
            from: null,
            to: null,
            time: null,
            speed: null,
            playing,
            loop,
        });
        window.history.replaceState(null, '', `${window.location.pathname}${next}`);
    }, [playing, loop]);

    const togglePlay = () => {
        if (!playing && !loop && index >= times.length - 1) {
            setIndex(0);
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

    if (fire == null) {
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
                        selectedTime={selectedTime}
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
                        <span className="fire-page__readout">
                            {formatDate(selectedTime)}
                            {times.length > 1 ? ` · ${index + 1}/${times.length}` : ''}
                        </span>
                    </div>

                    <input
                        type="range"
                        className="fire-page__range"
                        min={0}
                        max={Math.max(0, times.length - 1)}
                        value={index}
                        onChange={(event) => {
                            setPlaying(false);
                            setIndex(Number(event.target.value));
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
