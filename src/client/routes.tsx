import { Suspense, lazy } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { App } from './App';
import { FirePage } from './views/FirePage';
import { StoryListPage } from './views/StoryListPage';
import { StoryPage } from './views/StoryPage';
import { EventPage } from './views/EventPage';

const EditorialApp = lazy(() => import('./editorial/EditorialApp'));

const Loading = () => <div className="app-message">Loading…</div>;

export function AppRoutes() {
    return (
        <Suspense fallback={<Loading />}>
            <Routes>
                <Route path="/" element={<App />} />
                <Route path="/fires/:slug" element={<FirePage />} />
                <Route path="/events/:slug" element={<EventPage />} />
                <Route path="/stories" element={<StoryListPage />} />
                <Route path="/stories/:slug" element={<StoryPage />} />
                <Route path="/editorial/*" element={<EditorialApp />} />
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
