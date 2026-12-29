import { useEffect, useState } from 'react';
import {
    AppBar,
    Box,
    Button,
    CssBaseline,
    Toolbar,
    Typography,
    createTheme,
    ThemeProvider,
} from '@mui/material';
import { Link, Route, Routes } from 'react-router-dom';
import { AccountPage } from './AccountPage';
import { JobsPage } from './JobsPage';
import { LoginPage } from './LoginPage';
import { NotificationBell } from './NotificationBell';
import { QueuePage } from './QueuePage';
import { UsersPage } from './UsersPage';
import { WorkbenchPage } from './WorkbenchPage';
import { fetchMe, logout } from '../lib/api';
import type { AuthUser } from '../lib/api';

const theme = createTheme({
    palette: { mode: 'light' },
});

const linkSx = { color: 'inherit', textDecoration: 'underline' } as const;

export default function EditorialApp() {
    const [user, setUser] = useState<AuthUser | null | undefined>(undefined);

    useEffect(() => {
        fetchMe()
            .then((result) => setUser(result.user))
            .catch(() => setUser(null));
    }, []);

    if (user === undefined) {
        return <div className="app-message">Loading…</div>;
    }
    if (user == null) {
        return <LoginPage onLogin={setUser} />;
    }

    const signOut = async () => {
        await logout();
        setUser(null);
    };

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
                <AppBar position="static" color="primary" enableColorOnDark>
                    <Toolbar variant="dense" sx={{ gap: 2 }}>
                        <Typography variant="h6" component="div" sx={{ flexGrow: 1 }}>
                            Fire editorial
                        </Typography>
                        <NotificationBell />
                        {user.role === 'admin' && (
                            <>
                                <Typography
                                    variant="body2"
                                    component={Link}
                                    to="/editorial/jobs"
                                    sx={linkSx}
                                >
                                    Import log
                                </Typography>
                                <Typography
                                    variant="body2"
                                    component={Link}
                                    to="/editorial/users"
                                    sx={linkSx}
                                >
                                    Users
                                </Typography>
                            </>
                        )}
                        <Typography
                            variant="body2"
                            component={Link}
                            to="/editorial/account"
                            sx={linkSx}
                        >
                            {user.username}
                        </Typography>
                        <Typography variant="body2" component={Link} to="/" sx={linkSx}>
                            Back to map
                        </Typography>
                        <Button size="small" color="inherit" onClick={() => void signOut()}>
                            Sign out
                        </Button>
                    </Toolbar>
                </AppBar>
                <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                    <Routes>
                        <Route index element={<QueuePage />} />
                        <Route path="account" element={<AccountPage />} />
                        <Route
                            path="jobs"
                            element={
                                user.role === 'admin' ? (
                                    <JobsPage />
                                ) : (
                                    <Box sx={{ p: 2 }}>Admin access required.</Box>
                                )
                            }
                        />
                        <Route
                            path="users"
                            element={
                                user.role === 'admin' ? (
                                    <UsersPage currentUser={user} />
                                ) : (
                                    <Box sx={{ p: 2 }}>Admin access required.</Box>
                                )
                            }
                        />
                        <Route path="fires/:slug" element={<WorkbenchPage />} />
                    </Routes>
                </Box>
            </Box>
        </ThemeProvider>
    );
}
