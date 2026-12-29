import { Suspense, lazy } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { App } from './App';
import { FirePage } from './views/FirePage';
import { StoryListPage } from './views/StoryListPage';
import { StoryPage } from './views/StoryPage';
import { EventPage } from './views/EventPage';

const EditorialApp = lazy(() => import('./editorial/EditorialApp'));

const Loading = () => <div className="app-message">Loading…</div>;

const EditorialRedirect = () => {
    const location = useLocation();
    const suffix = location.pathname.replace(/^\/editorial/, '');
    return <Navigate to={`/manage${suffix}${location.search}${location.hash}`} replace />;
};

export function AppRoutes() {
    return (
        <Suspense fallback={<Loading />}>
            <Routes>
                <Route path="/" element={<App />} />
                <Route path="/fires/:slug" element={<FirePage />} />
                <Route path="/events/:slug" element={<EventPage />} />
                <Route path="/stories" element={<StoryListPage />} />
                <Route path="/stories/:slug" element={<StoryPage />} />
                <Route path="/manage/*" element={<EditorialApp />} />
                <Route path="/editorial/*" element={<EditorialRedirect />} />
                <Route
                    path="*"
                    element={
                        <div className="app-message">
                            Not found. <Link to="/">Back to the map</Link>.
                        </div>
                    }
                />
            </Routes>
        </Suspense>
    );
}
