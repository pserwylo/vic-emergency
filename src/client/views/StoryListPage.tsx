import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicNav } from '../components/PublicNav';
import { fetchFires } from '../lib/api';
import type { FireListItem } from '../lib/api';
import { formatHectares } from '../lib/area';

export function StoryListPage() {
    const [fires, setFires] = useState<FireListItem[]>([]);

    useEffect(() => {
        fetchFires({ significance: 'major' })
            .then(setFires)
            .catch(() => setFires([]));
    }, []);

    return (
        <>
            <PublicNav />
            <div className="simple-page">
                <h1>Stories</h1>
                <p className="simple-page__note">
                    Published interactive journalism will live here (the north star in TODO.md). For
                    now this lists the major fires that are ready to be written about.
                </p>
                <ul className="simple-page__list">
                    {fires.map((fire) => (
                        <li key={fire.id}>
                            <Link to={`/fires/${fire.slug}`}>
                                {fire.public_name ?? fire.official_name ?? fire.slug}
                            </Link>
                            {` — ${formatHectares(fire.peak_area_km2)}`}
                        </li>
                    ))}
                </ul>
            </div>
        </>
    );
}
