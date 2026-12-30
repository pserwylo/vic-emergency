import { Link, useParams } from 'react-router-dom';
import { PublicNav } from '../components/PublicNav';

export function StoryPage() {
    const { slug = '' } = useParams();
    return (
        <>
            <PublicNav />
            <div className="simple-page">
                <h1>Story: {slug}</h1>
                <p className="simple-page__note">
                    The scrollytelling shell is planned but not built yet. It will compose scenes
                    from the fire and time data; see docs/editorial-plan.md.
                </p>
                <p>
                    <Link to="/stories">All stories</Link>
                </p>
            </div>
        </>
    );
}
