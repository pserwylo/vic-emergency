import { StrictMode } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { createRoot } from 'react-dom/client';
import { AppRoutes } from './routes';
import './styles.css';

const container = document.getElementById('root');
if (!container) {
    throw new Error('Missing #root element');
}

createRoot(container).render(
    <StrictMode>
        <BrowserRouter>
            <AppRoutes />
        </BrowserRouter>
    </StrictMode>,
);
