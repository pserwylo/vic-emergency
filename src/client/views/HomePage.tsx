import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicNav } from '../components/PublicNav';
import { fetchFires } from '../lib/api';
import type { FireListItem } from '../lib/api';
import { formatHectares } from '../lib/area';
import { formatDate } from '../lib/time';

const featuredFires = (fires: FireListItem[]): FireListItem[] =>
    [...fires]
        .sort((a, b) => {
            if (b.significance_score !== a.significance_score) {
                return b.significance_score - a.significance_score;
            }
            return Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at);
        })
        .slice(0, 3);

const fireName = (fire: FireListItem): string =>
    fire.public_name ?? fire.official_name ?? fire.slug;

export function HomePage() {
    const [fires, setFires] = useState<FireListItem[] | null>(null);

    useEffect(() => {
        fetchFires({ status: 'confirmed' })
            .then((result) => setFires(featuredFires(result)))
            .catch(() => setFires([]));
    }, []);

    return (
        <div className="home">
            <PublicNav />
            <main>
                <section className="home__hero">
                    <p className="home__eyebrow">Victorian bushfire boundaries</p>
                    <h1 className="home__title">See how fires moved across Victoria.</h1>
                    <p className="home__lede">
                        Explore burn-area boundaries captured from the Vic Emergency feed, replay
                        how fires grew over time, and check the weather at each moment.
                    </p>
                    <div className="home__actions">
                        <Link to="/map" className="home__cta">
                            Explore the map
                        </Link>
                        <Link to="/stories" className="home__secondary">
                            Read stories
                        </Link>
                    </div>
                </section>

                <section className="home__section" aria-labelledby="featured-heading">
                    <div className="home__section-head">
                        <h2 id="featured-heading">Featured fires</h2>
                        <Link to="/map" className="home__section-link">
                            View all on the map
                        </Link>
                    </div>
                    {fires == null ? (
                        <p className="home__empty">Loading fires…</p>
                    ) : fires.length === 0 ? (
                        <p className="home__empty">
                            No confirmed fires are published yet.{' '}
                            <Link to="/map">Explore the map</Link> to see the full boundary history.
                        </p>
                    ) : (
                        <div className="home__cards">
                            {fires.map((fire) => (
                                <Link
                                    key={fire.id}
                                    to={`/fires/${fire.slug}`}
                                    className="home-card"
                                >
                                    <div className="home-card__top">
                                        <span className={`tier tier--${fire.significance}`}>
                                            {fire.significance}
                                        </span>
                                        <span className="home-card__seen">
                                            Last seen {formatDate(Date.parse(fire.last_seen_at))}
                                        </span>
                                    </div>
                                    <h3 className="home-card__name">{fireName(fire)}</h3>
                                    <p className="home-card__stats">
                                        {formatHectares(fire.peak_area_km2)} ·{' '}
                                        {Math.round(fire.span_days)} days · {fire.snapshot_count}{' '}
                                        snapshots
                                    </p>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}
