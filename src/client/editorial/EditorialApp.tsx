import {
    AppBar,
    Box,
    CssBaseline,
    Toolbar,
    Typography,
    createTheme,
    ThemeProvider,
} from '@mui/material';
import { Link, Route, Routes } from 'react-router-dom';
import { JobsPage } from './JobsPage';
import { QueuePage } from './QueuePage';
import { WorkbenchPage } from './WorkbenchPage';

const theme = createTheme({
    palette: { mode: 'light' },
});

export default function EditorialApp() {
    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
                <AppBar position="static" color="primary" enableColorOnDark>
                    <Toolbar variant="dense" sx={{ gap: 2 }}>
                        <Typography variant="h6" component="div" sx={{ flexGrow: 1 }}>
                            Fire editorial
                        </Typography>
                        <Typography
                            variant="body2"
                            component={Link}
                            to="/editorial/jobs"
                            sx={{ color: 'inherit', textDecoration: 'underline' }}
                        >
                            Import log
                        </Typography>
                        <Typography
                            variant="body2"
                            component={Link}
                            to="/"
                            sx={{ color: 'inherit', textDecoration: 'underline' }}
                        >
                            Back to map
                        </Typography>
                    </Toolbar>
                </AppBar>
                <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                    <Routes>
                        <Route index element={<QueuePage />} />
                        <Route path="jobs" element={<JobsPage />} />
                        <Route path="fires/:slug" element={<WorkbenchPage />} />
                    </Routes>
                </Box>
            </Box>
        </ThemeProvider>
    );
}
