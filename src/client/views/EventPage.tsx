import { Link, useParams } from 'react-router-dom';
import { PublicNav } from '../components/PublicNav';

export function EventPage() {
    const { slug = '' } = useParams();
    return (
        <>
            <PublicNav />
            <div className="simple-page">
                <h1>Event: {slug}</h1>
                <p className="simple-page__note">
                    Complex/event pages (e.g. Otway Complex, Mallee Complex) are planned but not
                    built yet. They will group the named fires that belong to one campaign.
                </p>
                <p>
                    <Link to="/map">Back to the map</Link>
                </p>
            </div>
        </>
    );
}
