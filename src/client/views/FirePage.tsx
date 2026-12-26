import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FeatureCollection } from 'geojson';
import { MapView } from '../components/MapView';
import { fetchFire, fetchFireGeojson, fetchFireMembers } from '../lib/api';
import type { FireDetail, FireMember } from '../lib/api';
import type { BBox } from '../lib/url';
import { formatDate } from '../lib/time';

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
    const [fire, setFire] = useState<FireDetail | null>(null);
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [members, setMembers] = useState<FireMember[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [index, setIndex] = useState(0);

    useEffect(() => {
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                setFire(detail);
                setCollection(geojson);
                setMembers(memberRows);
                setIndex(Math.max(0, memberRows.length - 1));
            })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [slug]);

    const times = useMemo(
        () => members.map((m) => Date.parse(m.created_at)).sort((a, b) => a - b),
        [members],
    );
    const selectedTime = times[index] ?? 0;

    const bounds = useMemo(
        () => (collection == null ? null : computeBounds(collection)),
        [collection],
    );

    const filtered = useMemo<FeatureCollection | null>(() => {
        if (collection == null) {
            return null;
        }
        const features = collection.features.filter((feature) => {
            const changedAt = (feature.properties as { changedAt?: string } | null)?.changedAt;
            const time = changedAt == null ? NaN : Date.parse(changedAt);
            return Number.isNaN(time) || time <= selectedTime;
        });
        return { type: 'FeatureCollection', features };
    }, [collection, selectedTime]);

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
                        {`${Math.round(fire.span_days)} days · ${fire.snapshot_count} snapshots`}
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
                    {filtered != null && (
                        <MapView
                            collection={filtered}
                            highlights={null}
                            selectedTime={selectedTime}
                            initialBounds={bounds}
                            onBoundsChange={noop}
                        />
                    )}
                </div>

                <aside className="fire-page__side">
                    <label className="fire-page__slider">
                        <span>{formatDate(selectedTime)}</span>
                        <input
                            type="range"
                            min={0}
                            max={Math.max(0, times.length - 1)}
                            value={index}
                            onChange={(event) => setIndex(Number(event.target.value))}
                        />
                    </label>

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
